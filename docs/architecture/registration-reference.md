# Registration, auth and email-pipeline invariants: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `registration-and-email.md` and `auth-sessions.md`. Change a rule there
first, then record the story here.


Full narrative: `docs/architecture/admin-portal.md`.

## Password reset is deliberately non-enumerating

`POST /api/auth/forgot-password` / `/reset-password` / `/resend-reset-code`
(`PasswordResetService`). A reset for an email with **no account** must return the exact same
response as a registered one: same `200`, same generic body, and it must consume the **same
rate-limit quota** — `checkSendAllowed` runs *before* the `existsByEmail` check, not after.
Gating it on the known-email branch would let an attacker distinguish known from unknown by
which emails eventually 429. Any new error message or "no account found" UI state must preserve
this indistinguishability.

Codes are limited **per address** as well as per IP: 5 an hour and 10 a day
(`PasswordResetRateLimiter`), a new request and a resend drawing on the same allowance. It is spent
for every submitted address, known or not, for the reason above, and after the per-IP check, so a
caller that check refuses cannot use up somebody else's allowance. Lower keeps production's values;
only the local profile raises them. `PasswordResetPerEmailLimitTest` pins all of it.

**The code and the resend say nothing either** (2.7's end user test, number 27). A code only ever exists for an email
that has an account, so "expired", "too many tries" or "wait a minute" each told a stranger that it has one. Every code
that isn't taken gets one answer (wrong, run out, locked, never asked for), a resend too soon or for an unknown email
is a silent 200 that has spent the address's allowance like any other, and the page counts its 60 seconds down by
itself for every email. **Each of the three also takes as long**: the code is hashed, or compared with
`AuthService.DUMMY_HASH`, before the account is looked for (157 ms against 7 before). A try at a code therefore costs
BCrypt work for any address, so it draws on signing in's per-IP and global allowance, never its per-email one: that
would refuse the sign-in that follows a reset. A sign-up's resend does answer 404 and 429: there the person has just typed a new account.

## A sign-up code confirms one form

`pending_registrations` holds one row per email, and sending the form again replaces it: the way back from
a mistyped name or password. The emailed code proves who owns the address, not which form was sent, so the
form gets a key too. `register` returns it, the confirm screen carries it in router state beside the
email, and `confirmEmail` refuses a key that isn't the current row's with "This sign-up was started again
somewhere else." Nothing is spent or deleted by that refusal, so the newer form still goes through.

The key is a MAC over the row's salted password hash (`SignUpKey`), not a column: it differs for every
form, survives a resend, and needed no migration. It is recorded as `CONFIRM_NOT_FOUND` with its own
detail rather than as a new event type, which the previous server could not read after a rollback.

A request without a key confirms on the code alone, because App Store builds older than 2.5 don't send
one. Require it once `NATIVE_MIN_SUPPORTED_BUILD` is past them.

Tests: `AuthControllerTest.aCodeOnlyConfirmsTheFormItsKeyCameFrom` and `theKeyStillFitsAfterAResend`,
`AuthControllerRateLimitTest.askingAboutATakenAddressUsesTheIpsAllowance`.

## The async email pipeline must never silently swallow a task

This whole section exists because a real registration vanished with zero trace. See
`docs/incidents/2026-08-01-email-blind-spots-and-delete-timeout.md`.

- **Every email goes through the transactional outbox** (`outbox.Outbox`, table `outbox`). The
  listeners are plain synchronous `@EventListener`s that write a row **inside the publisher's
  transaction**, so the email commits or rolls back with the change that caused it. The row is
  tried straight after commit (on `emailTaskExecutor`), and any replica's poll retries it with
  backoff, then records FAILED. **Never send an email directly from a request, a listener or an
  `afterCommit` hook.** That holds the only copy in one JVM's memory, and a replica scaling in loses
  it. Full design: `docs/architecture/scaling.md`.
  - **One outbox row = one email.** A row is retried whole, so a handler that sent two emails would
    resend the first whenever the second failed. `MembershipAcceptedEvent` enqueues two rows.
  - **A handler's name is stored on the row.** Renaming one strands its pending rows (they FAIL as
    unknown). Add the new name, and keep the old until it drains.
  - **Delivery is at-least-once.** A replica dying between ACS accepting a send and the row being
    marked SENT means one duplicate email. Accepted, and far better than a silent loss.
  - **FAILED is recorded once, after the LAST attempt**, with the real reason plus "after N attempts".
    A failure that a retry recovers is a log line, not an audit event or an alert.
    `RegistrationDispatchWatchdog`'s grace period (15 min) must outlast the whole retry schedule
    (~9.5 min, `OutboxProperties`), or a row still retrying is reported as never dispatched.
  - Integration tests run the outbox with **one attempt and no poll** (`AbstractIntegrationTest`),
    so a stubbed failure shows FAILED at once and no retry lands in a later test's stubbing.
    `OutboxTest` covers retries, leases and concurrent pollers.
- `AsyncConfig`'s `emailTaskExecutor` uses **`CallerRunsPolicy`**, not the `ThreadPoolTaskExecutor`
  default (`AbortPolicy`). With the outbox, a dropped task would only delay a send to the next poll,
  but there is still no reason to drop one. Do not change this.
- `RegistrationEmailEventListener`'s handlers isolate the **SEND attempt** from the **AUDIT WRITE**
  (`recordSafely`). A failure persisting the *SENT* row must never be misreported as the email
  having failed, and must never make the outbox resend an email that already went out.
- `RegistrationAuditService.record` is **`REQUIRES_NEW`** — load-bearing. Several failure branches
  record-then-throw from a transaction that is not `noRollbackFor`-exempted; without its own
  transaction the audit row recording the failure would roll back with everything else.
- `RegistrationDispatchWatchdog` (`@Scheduled`, every 5 min) is the last-resort net for failure
  modes nobody anticipated. It's what makes "no blind spots" actually true rather than true only
  for the modes someone thought to `catch`.
- `AdminAlertEventListener` records `ADMIN_ALERT_FAILED` if an alert email itself fails —
  deliberately **not** in `RegistrationAuditService`'s `ALERTABLE` set, since an alert about a
  failed alert would recurse.
- Password-reset emails get identical SENT/FAILED audit coverage to registration emails.

- `ContactEmailEventListener` follows the same shape for Contact Us submissions, but records the
  outcome **on the `contact_messages` row itself** (`alert_status` / `alert_message_id` /
  `alert_detail`) rather than as a separate audit event — the row already exists and is what the
  admin reads, so "was I actually told about this?" is answerable without correlating two tables.
  `alert_status` is inserted as **`PENDING`**, which is what keeps "the listener never ran" visibly
  distinct from "it ran and succeeded". Its status write goes through `ContactAlertStatusService`,
  which is `REQUIRES_NEW` for the same reason `RegistrationAuditService.record` is.
- **`sendAdminAlert` is plain-text only, and that is load-bearing now that a contact body embeds
  text a household member typed** — with no HTML part there is nothing for markup in that text to
  inject into. Do not give it a template. The subject is stripped of CR/LF before it reaches the
  mail API, because a subject line is an email *header*.
- **The Contact Us alert mails `ADMIN_EMAILS`, not the submitter**, so `e2eNoopRecipientPattern`
  must cover the admin address or every e2e run sends real mail. Both `application-local.yml` and
  `application-lower.yml` therefore match `nate+huddleadmin@starner.co` as well as the
  `huddle+e2e-` households. Production sets no pattern at all, so it still mails for real.
  - ⚠️ **That admin literal is a third independently-maintained copy**, alongside
    `worktrac-deploy`'s `config/{lower,production}/backend-env.json` and its two deploy workflows.
    If `ADMIN_EMAILS` ever changes, these patterns must change with it — otherwise e2e silently
    starts sending real mail again. `EmailServiceE2eNoopTest` pins the deployed regex against both
    addresses, and against `huddle+livewiretest-` still falling *outside* it (widening the pattern
    must never swallow `live-email-canary.spec.ts`'s deliberate real send).
  - Widening lower's pattern also silences lower's registration send/delivery **failure** alert
    emails, which share `sendAdminAlert`. Deliberate: the no-op skips only the ACS call, so every
    `RegistrationEvent` row is still written and the Activity tab still shows the failure.

**General rule:** an async dispatch mechanism must never have a code path where "the task didn't
run" and "the task ran and nothing went wrong" are indistinguishable from the outside.

## Security notices: the login is told whenever its way in changes

`user.SecurityNoticeEvent` → `EmailService.sendSecurityNotice`, through the same outbox and
`RegistrationEmailEventListener` as every other email (`email.security-notice`). Sent for: a
password changed (`PasswordChangeService.changePassword`), a first password added
(`setInitialPassword`), Apple / Google connected or disconnected (`SocialSignInService`), and Apple
sign-in turned off from Apple's side (`AppleNotificationService`). The pattern Google, Apple and
banks use, so a change somebody did not make gets noticed.

- **⚠️ Published only on the success path, inside the change's own transaction.** So a refused
  change sends nothing — and that matters most on `changePassword`, whose wrong-password branch
  COMMITS (`noRollbackFor`, for the attempt count): a notice published before the check would go
  out for every guess. The idempotent "already connected" return publishes nothing either.
  `ChangePasswordTest#aWrongCurrentPasswordEmailsNothing` and
  `SocialSignInTest$SecurityNotices#connectingTheSameIdentityAgainSendsNoSecondNotice` were both
  verified red by moving the publish.
- **⚠️ The remedy differs by kind, and the connect one is not "reset your password".** A reset
  would leave somebody else's connected account able to sign straight back in, so a connection says
  to disconnect it (which also signs every other device out), then change the password. Every other
  kind points at Forgot password, which works for any login, including one with no password.
  `EmailServiceSecurityNoticeTest` pins each wording.
- **Apple turning sign-in off carries `stillHasWayIn`.** When Apple was the last way in, the email
  is the only place that says how to get back (a reset). Verified red by hard-coding it.
- **Deliberately plain:** what changed, when (in UTC, since the server does not know the reader's
  zone), and what to do. No device, no location, and no link but "Open Huddle" — a security email
  carrying a sign-in link is the shape phishing copies.
- `SECURITY_NOTICE_EMAIL_FAILED` is in `ALERTABLE`: the reader may be the one locked out, so a
  notice that never went out must reach a person.
- The event carries its time as epoch millis, not an `Instant`: the outbox's ObjectMapper has no
  java.time module.

### Connecting an AI app emails the login that approved it

`aiconnect.AiAppConnectedEvent` → `EmailService.sendAiAppConnected` (`email.ai-app-connected`),
published in `AiOAuthService.approve`'s transaction after every check, so the same rules as the
security notices hold: a refused, denied or rolled-back request sends nothing, the time is UTC, the
only link is "Open Huddle", and the remedy is Forgot password (a reset also ends that login's AI
connections). A local app names itself, so its name is never the subject. `AI_APP_CONNECTED_EMAIL_FAILED`
is in `ALERTABLE`. Details: `.claude/rules/ai-connector.md`.

### Deleting a household emails every login that had a way in

`account.AccountDeletedEvent` → `EmailService.sendAccountDeleted` (`email.account-deleted`), one
outbox row per login, published at the end of `AccountDeletionService.deleteAccount`, inside its
transaction. Same reasoning as the security notices: deletion takes the password or a fresh Apple /
Google sign-in, so one nobody meant is a stolen credential, and for every OTHER member it is the only
explanation of why the app stopped letting them in.

- **Emails are captured BEFORE the deletes; `loginRemains` is asked AFTER the reap.** Before, there
  is nothing left to ask who the household's logins were; after, `existsByEmail` tells truthfully
  whether a login was kept because it belongs to another household. The email says which.
- **A refused or rolled-back deletion sends nothing**, because the row is in the transaction.
  `AccountDeletionTest#aRefusedDeletionEmailsNobody` is red only if the email ESCAPES the transaction
  (a listener sending directly); where the publish sits inside it does not matter.
- **Billing is said to the deleter only.** A web plan was cancelled with it (the Stripe outbox row
  beside this one); an **App Store subscription is still billing** and only the subscriber can stop
  it, so the email says where to cancel. Members never paid.
- **No "Open Huddle" for a login that no longer exists**: it would open a sign-in that can only
  fail. `EmailService.noticeHtml` drops `simple-notice.html`'s button (between `<!--CTA-->` markers) for this. The only address
  offered is support's (`support@huddle.fitness`, what the marketing site publishes), never a link
  that signs in.
- `ACCOUNT_DELETED_EMAIL_FAILED` is in `ALERTABLE`.

## Changing a login's email (`EmailChangeService`, V152 `email_changes`)

`/api/user/email/change` (`CHANGE_OWN_EMAIL`, every role, acts on `currentUser.userId()` only) and
the two permitAll routes `/api/auth/email-change/secure{,/preview}`. Full narrative:
`docs/architecture/change-email.md`. Pinned by `EmailChangeTest` unless named otherwise.

- **Nothing changes until the code mailed to the NEW address is entered.** Starting checks the
  proof (the current password through the login's own lockout, or `ReconfirmationService` for a
  login with no password), then mails a code. The address on the login moves only at confirm.
  A missing password is a 403 that costs no attempt; a wrong one counts toward the ten-strike
  lockout, like `/login`. Never 401: this is a signed-in route (`backend-core.md`).
- **⚠️ Confirming bumps `token_version` and answers a replacement session**, exactly like changing a
  password: every other device and every AI connection signs in again, and the client must put the
  token through `establishSession` (`AuthContext.confirmEmailChange`).
- **An address that belongs to another login is refused with ONE 409** ("already used by another
  Huddle login"), checked at start AND again at confirm under the user's row lock, with a unique-
  index violation also mapped to it. A non-admin moving onto an `ADMIN_EMAILS` address gets the
  same sentence, never a different one (that would name the admin addresses). The person is
  signed in and proved their password, so "taken" leaks no more than registration does.
- **The old address is told, and its email carries the one remedy that works without a password:
  "This wasn't me: secure my account".** ⚠️ **This is the deliberate exception to "no link but
  Open Huddle" above.** Whoever changed the email holds the password and every session, so a reset
  sent to the new address would go to them; the old address is the only thing the real owner still
  controls. The link (`/secure-account?c=<id>&t=<token>`, built on `appOrigin`) lives 7 days, is
  BCrypt'd at rest, has its own 5-attempt ceiling (checked before the compare, `noRollbackFor`, the
  invite rule), and answers ONE 403 sentence for every failure. Using it: puts the old address back
  (409 if another login has since taken it), sets a new password, clears the lockout, removes every
  Apple / Google identity connected SINCE the change (older ones stay), bumps `token_version`,
  cancels any pending change and retires **every** live link on the login, then audits the
  always-alerting `EMAIL_CHANGE_SECURED`. It signs nobody in.
  - **Retiring every link is load-bearing**: an attacker who chained a second change would
    otherwise hold a link of their own that could take the address back.
    `retiresEveryOtherLinkOnTheLogin` was red without it; `fiveBadTokensLockTheLinkOut` was red
    without `noRollbackFor`.
  - The new address gets a plain "this is now your Huddle email" notice too, with "Open Huddle".
- **Three emails, three outbox rows** (`email.email-change-code`, `-notice`, `-confirmation`), each
  with SENT/FAILED audit rows; the FAILED ones are `ALERTABLE` and in `SEND_FAILURE_TYPES`.
  `EMAIL_CHANGE_IN_USE` and `_WRONG_CODE` are capped `REFUSALS`.
- **Stripe follows, through the outbox** (`billing.StripeCustomerEmailSync`): each household this
  login OWNS with a Stripe customer gets its customer's email updated, but only while that email
  still equals the OLD address, so an address a person set in the Stripe portal is left alone.
  The App Store keeps its own Apple ID and is not touched.
- **Rows are kept 30 days** (`EmailChangeRetention`, ShedLock'd), comfortably past the link's 7.
- e2e reads the code through `TestCodeCache` like every other, and the link through the key-gated
  `GET /api/auth/test/pending-secure-link`, which plants a known token (the raw one is longer
  than `test_codes.code` allows).

## Two levels of email truth — never conflate

1. **Send accepted** — `EmailService.send` inspects ACS's `EmailSendResult.getStatus()`/
   `getError()` and throws `EmailSendException` on anything but `SUCCEEDED`; returns the ACS
   `messageId` on success.
   - **⚠️ Once ACS has ACCEPTED a send, `send` must never throw — throwing is what makes the outbox
     resend.** `beginSend` returning means ACS took it. If ACS has not confirmed it within
     `SEND_TIMEOUT` (or its status polls fail), `send` returns the messageId and records
     `EMAIL_SEND_UNCONFIRMED` instead. Use `waitUntil`, never `waitForCompletion(timeout)`, which
     throws when the wait runs out: on 2026-11-12 that resent every email up to five times and
     reported each one FAILED (`docs/incidents/2026-11-12-acs-slow-confirmation-resent-accepted-email.md`).
     A failure confirmed *within* the wait still throws, unchanged — that is the 2026-08-01
     guarantee, and `EmailServiceSendOutcomeTest` pins both.
   - **An unconfirmed send's outcome rests on its delivery report**, so
     `RegistrationDispatchWatchdog` records the alertable `EMAIL_DELIVERY_REPORT_MISSING` for any
     `EMAIL_SEND_UNCONFIRMED` with no report for its messageId after 24 hours. That grace must
     outlast an ACS slowdown (reports took ~10 hours on 2026-11-12), or every late email alerts.
     The recording lives in `EmailService.send` on purpose: it is the one place every email kind —
     admin and Contact Us alerts included — passes through.
2. **Actually delivered** — arrives later out of band via Event Grid
   (`Microsoft.Communication.EmailDeliveryReportReceived`) → `EmailDeliveryWebhookController`,
   correlated by that same `messageId`. Its `permitAll()` route is gated by a shared-secret query
   param (`EMAIL_DELIVERY_WEBHOOK_KEY`), compared with `MessageDigest.isEqual` (constant time,
   like `TestSupportController`'s key), never `String.equals`. A new environment needs its own Event Grid subscription
   or these events never arrive.

Every failure event's `detail` carries the **real reason** (ACS code, the recipient server's SMTP
diagnostic, the specific rate limiter), not just an event-type label.

## Registration observability

- Every lifecycle step is persisted as a `RegistrationEvent` (V44). A request that never reaches
  `RegistrationService` at all is captured as `UNEXPECTED_ERROR` from `GlobalExceptionHandler`.
  This does **not** cover a full outage — recording an event is itself a DB write.
- Extracting the email there needs
  `WebUtils.getNativeRequest(request, ContentCachingRequestWrapper.class)`, **not** a plain
  `instanceof` check — Spring Security wraps the request in further layers in between.
- No admin "resend" action exists, on purpose: a stuck pending registration isn't a real account
  yet, so re-registering the same email already works.
- **⚠️ A refusal's audit row is capped; a real outcome's never is.** The `REFUSALS` set in
  `RegistrationAuditService` (over-limit sign-ups, duplicate addresses, confirms and resends for no
  sign-up, wrong/expired/locked codes, `UNEXPECTED_ERROR`) shares one hourly cap per replica
  (`common/RecordingCap`, `REFUSALS_PER_HOUR`); past it the drop is logged, not stored. Before it, the
  limiter refused the EMAIL but still wrote the ROW, and a confirm for an address with no sign-up
  had no limit at all, so a loop of anonymous requests grew `registration_events` without bound
  (pre-1.6 security review, 2026-12-02). **Never add a type a real person's outcome depends on**
  (a sign-up starting, a code or email sent or failed, a confirm succeeding, anything `ALERTABLE`).
  `aFloodOfRefusalsIsCappedButARealSignUpIsStillRecorded` (red-checked).
- **Kept 90 days, then deleted** (`UsageDataRetention`, `app.retention.registration-events-days`,
  in `DELETE TOP (5000)` batches; Duet loop 3, P4), and **blanked when the login is deleted**
  (`RegistrationEventRepository.forgetEmail`: email emptied, IP nulled, any detail naming the
  address nulled). Blanked, not deleted, so the admin Activity counts for the last 90 days still
  add up. The privacy policy says both ("How long we keep things"); change the two together.
- **The member-revoke email says when the login itself was deleted**
  (`MembershipRevokedEvent.loginDeleted` -> `EmailService.sendLoginRevoked`): no Sign in button then,
  since there is nothing left to sign in to. A queued event from before the field reads false.
- **An email to a login the same change deleted is audited without its address**
  (`RegistrationEmailEventListener`'s `auditAs`, `FORGOTTEN`): the member-revoke email when
  `loginDeleted`, the household-deleted email when `!loginRemains`. The row is still written, so the
  send's outcome and the counts stay. Round 1 of Duet loop 3 found the revoke email's own SENT row
  putting the address back on the Activity tab after `forgetEmail` had blanked the rest. A new email
  sent to a login that is being deleted needs the same. (The `outbox` row itself still holds the
  address until its 30-day SENT retention; it is admin-only and not shown on Activity.)
  The admin Activity tab draws a blank address as *deleted login* (`AdminActivity.jsx`).

## JWT role claim

`JwtService` carries the role; `JwtAuthenticationFilter` builds the authority from it. A token
minted before the claim existed parses with role defaulting to **`USER`**, not failing closed to
`ADMIN`. **Never invert that default.**

## Login has TWO response shapes, and the common one must never move

`POST /api/auth/login` answers with a session (`token` set, plus `account`/`membership`/`person`)
when the credential resolves to exactly one membership — **byte-for-byte what it always did**,
which is every household today. Two or more memberships answer `token: null` plus `households[]`
and a `selectionToken`, and `POST /api/auth/session` mints the real thing from a chosen account id.

- **The client branches on `token == null`, not a status field.** One nullable it already had to
  read beats a second vocabulary both sides must agree on, and it fails safe: a client that ignores
  `households` entirely sees a null token and reports a failed sign-in rather than acting on a
  token it cannot use.
- **Zero memberships stays a 401** with a specific message ("no longer attached to a household"),
  not a 403 with a code. They proved the password, so this reveals nothing — and there is nothing
  for the client to branch on.
- **`POST /api/auth/session` serves BOTH finishing a login and switching household.** One route, so
  the two cannot drift. No password on either path, which is why `AuthService.startSession`'s two
  checks — **the token version, then the membership** — are the entire security of it. A household
  you are not in answers **404, not 403** — a 403 confirms the account id is real, which is an
  enumeration oracle spanning households.
### ⚠️ `TokenAuthenticator` is the ONLY definition of "this token is valid right now"

**"Valid" used to mean two different things and only one of them was reachable by name**, which is
the root cause of both holes below rather than a tidiness complaint. `JwtService.parseToken`
answers what a token can answer *about itself* — signature, expiry, no `scp`, an `accountId`. The
rest — `tv` against the live `users` row, and a membership that still exists — lived **inline
inside `JwtAuthenticationFilter`**. So "fully validated" was a property of *having gone through the
filter*, not something a caller could ask for, and `parseToken` reads as complete when it is half.

`POST /api/auth/session` cannot use the filter (a selection token deliberately cannot authenticate
through one), reached for the only public thing available, and therefore accepted tokens every
other route already refused — see the two bullets below.

- **`JwtService.parseToken` and `parseSelectionToken` are package-private, and that is the whole
  enforcement mechanism.** `TokenAuthenticator` lives in `..security` beside them; `AuthController`
  lives in `..user` and **cannot compile a call to either**. Verified by writing the violation and
  watching javac refuse it (*"parseToken is not public … cannot be accessed from outside package"*).
  A guard test would only report the mistake afterwards; this makes it unwritable.
  **Do not widen them back to public, and do not add a public wrapper returning their result
  unchanged** — both re-open the hole and neither fails a test.
- **Two public methods, and neither returns an unvalidated principal.** `authenticate` (the filter's
  path, and the full-token half of `/session`) and `authenticateForAccountChoice` (`/session`
  only, either kind, selection first). Adding a "just parse it for me" convenience method rebuilds
  the trap this class exists to close.
- **The two kinds are validated differently, deliberately.** A full token names a household, so its
  membership is checked; a selection token names none — which is the entire point of it — so only
  `tv` is. That asymmetry is why `authenticateForAccountChoice` returns a bare `TokenIdentity`
  rather than a principal: at that moment the caller genuinely has a user and no account.
- **⚠️ Polarity is absent-means-CURRENT** for `tv`, like `role` and `scp`: a token minted before the
  claim existed parses as **0** and matches a never-bumped row. Inverting it signs out **every
  user at deploy**. Nothing asserted this for a long time — every other test mints tokens through
  `JwtService`, which always writes the claim, so only a hand-built token with no `tv` can catch it.
  `JwtServiceTest#aTokenWithNoVersionClaimReadsAsZeroAndKeepsWorking` is that test; verified
  non-vacuous by flipping the default to −1.

#### The two holes this closed on `/api/auth/session`

- **A password-revoked token could be swapped for a live one.** `tv` was never compared, so the
  route handed back a fresh 30-day token in exchange for one every other route already refused:
  *changing your password because you believed you were compromised did not sign the attacker out*,
  as long as they called this once. Proven live before the fix (`/me` → 401, `/session` → 200 with
  a working token). A selection token is covered too — it carries `tv`, minted against the value
  current at login, so a password changed from another device while the picker is on screen
  invalidates it.
- **A token for a household you had been REMOVED from still bought a session elsewhere.** The route
  only ever checked the household being asked *for*, never the one the token was scoped *to*. Every
  other route refuses that token outright. Not a lockout: the 401 signs them out and signing in
  again reaches the households they do still belong to.

Both are 401, correctly, and this is **not** the trap `backend-core.md` warns about: what failed
*is* the token that made the request, not a second credential beside it. The `tv`/membership checks
come **before** the requested-household lookup, so a revoked token cannot be told from a wrong
account id — answering 404 first would confirm the token still works.

`AuthService.startSession` **also** re-checks `tv`, and that redundancy is deliberate: it has a
caller with no token at all (`PasswordChangeService`, passing the version it just minted), so it
cannot assume validation happened upstream. One entry point that always checks is harder to misuse
than two where one skips it.

Pins: `HouseholdSwitchTest#aTokenRevokedByAPasswordChangeCannotBeSwappedForAFreshOne`,
`#aSelectionTokenIsRefusedOnceThePasswordChangesUnderIt`,
`#aTokenForAHouseholdYouWereRemovedFromCannotMintASessionElsewhere`. All three assert the stale
token is genuinely dead on `/me` first, or they would prove nothing.

**Other credential kinds are legitimately separate.** Stripe's `Stripe-Signature` and the
test-support `X-E2E-Test-Key` are different credentials with their own verifiers. Consistency means
*one verifier per kind*, not one verifier for all kinds — don't fold them in here.

## Member-login invites — what the OWNER must not be able to learn

`POST /api/account/logins/{personId}/invite` (owner, `MANAGE_LOGINS`) creates a
`membership_invites` row; `POST /api/auth/accept-invite` (permitAll) turns it into a membership.
The table deliberately mirrors `pending_registrations`: BCrypt'd secret, expiry, attempt ceiling,
resend cooldown.

- **⚠️ BOTH invite paths require acceptance, and the two must be INDISTINGUISHABLE to the owner.**
  Whether the invited address already has a Huddle account or not, the owner sees one outcome —
  `INVITED` — and the membership exists only once the invitee acts. Attaching it immediately for a
  known address would be a **user-enumeration oracle**: anyone with a household could type an
  address and learn whether that person uses Huddle, through a route needing no password. It leaks
  exactly what `PasswordResetService`'s non-enumerating design and `DUMMY_HASH` exist to hide.
  The **email body** differs (choose a password vs. sign in with the one you have); nothing the
  owner can observe does. `MembershipInviteTest` pins this by asserting the two responses carry
  identical field sets.
- **A fourth `PersonLoginDto` state meaning "activated instantly" would reintroduce that oracle.**
  Three states exist — `NONE`, `INVITED`, `ACTIVE` — and an expired invite reads as `NONE`, because
  showing it as pending leaves the owner waiting on something that can never be accepted.
- **⚠️ Accept must survive the invited address registering its OWN household first.** By accept
  time the user exists, so blindly creating one collides on the unique email index and fails an
  otherwise-valid invitation. Accept looks the user up, creates only if genuinely absent, and
  **never touches an existing user's password** — an invitation silently changing somebody's
  credentials is the one thing a household owner must not be able to do.
- **⚠️ THE EMAILED TOKEN PROVES THE LINK, NEVER THE PERSON.** An address that already has a login
  must prove itself before the membership attaches, and there are exactly two ways: its
  **password**, checked through `AuthService.verifyCredentials` so it carries the same rate limits
  and the same ten-strike lockout as `/login`; or an **existing session belonging to that same
  address**, read via `CurrentUser.optional()`.
  - This was not always so. Accept used to mint a **full 30-day session for a known address with no
    credential check at all** — and since `/api/auth/session` takes a session token, its holder
    could then reach every other household that person belonged to, their own included. Any owner
    could cause a link with that power to be mailed to any address they could type, live 7 days,
    re-sendable 5 times. `MembershipInviteTest#anExistingAddressCannotJoinWithoutItsPassword` is
    the pin, and it asserts **no membership is created**, not just that the response is refused.
  - **Read the session through `CurrentUser.optional()`.** The SecurityContext only ever holds a
    principal `TokenAuthenticator` fully validated, `tv` included. `/api/auth/session` is the one
    route that reads the header itself, because a selection token cannot reach the filter — but it
    hands what it reads to that same validator. Nothing else needs to touch the header at all, and
    the weak half is package-private now, so nothing outside `..security` can.
  - Being signed in as **somebody else** proves nothing about the invitee and is refused. The
    client offers to switch; it must never swap identity silently.
  - A **missing** password is refused before `verifyCredentials`, so it costs the invitee no
    attempt — otherwise replaying the link is a way to lock them out of their own account without
    guessing a character. A **wrong** one still counts.
- **⚠️ `POST /api/auth/invite/preview` is token-gated, and that is what keeps it from being the
  forbidden oracle.** It answers `SIGN_IN` vs `SET_PASSWORD` so `/join` can ask the right question
  instead of offering one password field to everybody with "leave it blank if…". The oracle the
  bullet above forbids is the **owner's**, and an owner never sees this token — the raw value goes
  from `generateToken()` straight onto the event and into the email, and the owner's own response
  is a hardcoded `INVITED` row. The holder could already learn this by POSTing accept with a blank
  password. It runs the same `requireValidInvite` gauntlet, so a bad token burns an attempt here
  too and it cannot be a free guessing oracle.
- **⚠️ Accept and login share `AuthService.sessionOrPicker`**, so accepting returns the SAME two
  `AuthResponse` shapes a sign-in does — one membership signs straight in, two or more return the
  household picker plus a selection token. That is why joining needs no journey of its own: the
  client reads the same `token == null` it already read, and `JoinPage` renders the same
  `components/auth/AccountPicker` `LoginPage` does.
- **⚠️ NEITHER invite route may answer 401 — both refuse with 403 (and 423 when locked).** They are
  `permitAll`, but the browser attaches whatever session token it holds, and `api/client.js` reads
  **any** 401 on a token-bearing request as "your session expired": it clears the token and
  force-navigates to `/login`, with no per-route opt-out. So a signed-in person opening a stale or
  already-used link was thrown out of their own working session and never saw the reason. Same
  shape as `docs/incidents/2026-09-09-change-password-wrong-current-signs-out.md`.
  `MembershipInviteTest#noInviteRefusalEverAnswers401` and the e2e
  *"a dead invite link opened while signed in does not end that session"* pin it — the latter is
  the only test that can, since every other invite spec logs out before opening a link.
- **Every way an invitation can fail to authorize returns ONE refusal.** Wrong id, wrong token,
  expired, already accepted, locked out — the same status with the same sentence. Distinguishing
  them tells whoever holds a bad link which part to keep trying. The invariant is about the
  **sentence**, not the number; the number is 403 for the reason above.
- **⚠️ `requireValidInvite` needs `noRollbackFor`, and the attempt ceiling is inert without it.**
  The bad-token branch increments `attemptCount` and then throws; Spring's default
  rollback-on-RuntimeException discarded that increment **every time**, so the counter never left
  zero and `MAX_ATTEMPTS` had never once fired in production. `RegistrationService.confirmEmail`
  and `PasswordResetService.confirmReset` both carry the annotation with the same comment; the
  invite path was the one of the three that did not.
  `MembershipInviteTest#fiveWrongTokensLockTheInvitationOut` fails (counter 0, not 5) without it.
  The ceiling is checked **before** the BCrypt compare, so it also bounds the CPU an anonymous
  caller can spend on these two permitAll routes.
- **Accept must `accountAccessService.invalidate(userId, accountId)`.** It did not, which was
  survivable only while every accepter was signed out. A signed-in joiner whose device touched the
  household in the last 60s would otherwise be refused inside a household they had just joined.
- **A resend mints a NEW token**, so a link already in an inbox stops working. The usual reason to
  resend is that the first went astray, and leaving both live doubles the window a mis-sent link is
  usable. It also resets the attempt ceiling, which guards *one* secret.
- **A failed invite email is NOT recoverable by resending.** The raw token exists only on the
  `MembershipInviteIssuedEvent`; the row holds a BCrypt hash that cannot reproduce it. The owner
  must re-issue. That is why the failure is audited (`MEMBER_INVITE_EMAIL_FAILED`) rather than
  logged — from the owner's side, an invitation that never arrived is indistinguishable from one
  the recipient is ignoring.
- **The link carries an id AND a token** (`/join?i=<id>&t=<token>`). A BCrypt hash has a per-row
  salt, so there is no equality to index and the token alone cannot find its row.
- **⚠️ Any email CTA that appends its OWN path must build on `EmailService.appOrigin`, never bare
  `appUrl`.** `APP_EMAIL_APP_URL` is configured in every real environment as a full "open the app"
  link WITH a path already on it (`.../app/log`, confirmed live in lower and production), not a
  bare origin. `joinUrl()` once did `appUrl + "/join?..."` and produced `.../app/log/join?...`, a
  path the SPA has no route for — its catch-all silently sent every invite link to `/login` with
  nothing on screen to explain why. `appUrl` bare is still correct for the CTAs that just want to
  "open the app somewhere reasonable" (`sendRegistrationSuccess`, `sendAddedToHousehold`,
  `sendLoginRevoked`) — only a caller building a specific path of its own needs the origin.
- **⚠️ `membership_invites` has NO ACTION FKs to accounts, people AND users**, so both deletion
  paths clear invites **first**, and both null `invited_by_user_id` for users being reaped — a
  member's invitation in *another* household must survive their removal from this one.
- **Names are HTML-escaped into the invite template.** Person, household and owner names are free
  text the household typed; unescaped, a household name is a script injection into every invitee's
  inbox.
- **No CSS `transform` in email templates.** Gmail strips it: the success emails' checkmark was two
  borders of a box rotated 45°, and in Gmail it rendered as an unrotated "L". Draw shapes with a
  text glyph (`&#10003;`) or a table, never with a transform. `EmailTemplateCssTest` enforces it.

### ⚠️ The selection token: a credential that is deliberately not a session

`scp: "select"`, no `accountId`, five minutes. It buys exactly one thing — the right to call
`POST /api/auth/session` — and `JwtService.parseToken` refuses **any** token carrying `scp`.

- **That refusal must stay explicit.** A selection token also carries no `accountId`, so the null
  guard would reject it anyway — which means the security of this design would rest on an
  *absence*, one convenience field away ("let the picker preselect something") from silently
  becoming a full 30-day session. **Deleting the `scp` check and re-running the suite still
  passes**; `JwtServiceTest` mints the future mistake instead (`scp` **and** a valid `accountId`)
  and is the only thing that goes red.
- **Polarity is absent-means-FULL**, exactly like `role` and `tv`: every token minted before the
  claim existed carries none and must keep working. Inverting it signs out every existing user at
  deploy.
- **`SelectionPrincipal` is a separate type from `AccountPrincipal` on purpose** — the compiler then
  enforces what a comment could only ask for. **Do not give them a common supertype** to tidy up the
  one route that takes either: that route gets `TokenAuthenticator.TokenIdentity`, the narrow union
  of the two claims both legitimately carry, precisely so the types stay unrelated.
- **It is never stored.** The client sends it through `api/client.js`'s per-call `bearerOverride`;
  putting it in `localStorage` recreates the stranded-token shape of
  `docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`, where boot cannot tell a
  credential the server refuses by design from a live session whose server is briefly down.
- `/api/auth/session` is `permitAll` in `SecurityConfig` **because** a selection token cannot
  authenticate through the filter. It reads the header itself — but validation goes through
  `TokenAuthenticator`, the same one the filter uses. Reading the header and validating what is in
  it are different jobs, and this route used to do only the first; see the `TokenAuthenticator`
  section above.

## A blank account name defaults to `personName + "'s Household"` — and only a Pro arrival is asked

`RegistrationService`'s account-creation overload (around line 265) is the ONLY place that default
is written; a blank/null `accountNameRaw` always becomes `"'s Household"`, regardless of which
plan someone eventually buys — Pro is purchased later via checkout, never chosen at registration,
so this method genuinely cannot know.

**Sign up doesn't ask for a name** (Nate, 2026-12-27, "Only the shorter form"): name, email and password, and the
household is called after the person. Renaming it is `PUT /api/account/name` (`AccountService.rename`), for whoever
may manage the household, from Profile's "Change". An installed app that still sends a name is still honored.

⚠️ **A Pro arrival (`/register?plan=pro`, from `marketing/for-trainers.html`; see `MARKETING_PLAN_INTENTS`) is still
asked, and a blank box submits `"{name}'s Account"` explicitly.** Without that, a trainer's default bakes in the
word "household", which a client then reads back verbatim in their own invite email
(`MembershipInviteIssuedEvent.accountNoun` only fixes the *noun* sentence; the account's own NAME is this field).
`RegisterPage.jsx`'s placeholder promises that same default, so the two move together.

## A mistyped address has a way back ("Change email")

`ConfirmEmailPage` offers it on the letter, under the address: back to `/register` (with `?plan=` kept) carrying the
name, a trainer's account name and email in router state, never the password. Nothing is undone on the
server: no account exists until a code is confirmed, and the pending sign-up for the wrong
address expires on its own. Before it, the confirm screen had no exit, and the App Store app has
no browser Back. **Its label must not contain "Start over"** -- the Signing-you-in overlay's
escape on the same screen is selected by that substring. Pinned in `ConfirmEmailPage.test.jsx`,
`RegisterPage.test.jsx` and `new-user-polish.spec.ts`.

## Templates: one frame, and none scrolls sideways

Nate chose the look on 2026-12-26 (screen 9, round 2) and asked that no email scroll sideways on a phone:
"some of the emails were fixed, but others weren't". Six of the seven templates had a card fixed at 600px;
the fix of 2026-12-03 reached only `simple-notice.html`, the one that had been reported.

- **`frame.html` is the page, the band and the footer; a body goes in its `{{CONTENT}}`.** `code.html` is all
  three codes, `simple-notice.html` everything that is a heading, some sentences and at most one button, and
  `membership-invite.html` the invite. A second copy of the frame is how the fix missed six of them.
- **The card is `width:100%; max-width:560px`, in a fixed-layout table**, so what is inside can never widen it.
  Outlook for Windows ignores `max-width`, so it gets its own 560px table in an `<!--[if mso]>` comment.
- **Long text wraps anywhere** (`word-break:break-word` for Gmail, `overflow-wrap:anywhere` for the rest).
  Names, households and addresses are what people typed, and the invite's button carries a household's name.
  Only each half of a code is `nowrap`; with very large text the halves go on two lines.
- **The layout is in `style` attributes.** Some mail apps drop `<style>`, which holds only dark mode's colors.
- **The band's `bgcolor` comes first, then the gradient**, which Outlook ignores. The logo's `alt` is styled
  light and large, because mail apps block pictures until asked.
- **The button is `#B8552F`, not the brand orange**: white on `#E8734A` is 3:1, too faint to read.

`EveryEmailTest` builds every email `EmailService` can send, with 100-character names and addresses, checks
these rules, and fails when a `send…` method isn't in its list. `EMAIL_SAMPLES_DIR=/some/dir` writes each
one out as a page to look at. `e2e/tests/emails-fit-a-phone.spec.ts` measures every template in a browser at
320 and 402px, with large text and with `<style>` dropped. Neither is a real mail app: after changing the
frame, send one to Gmail and Apple Mail on a phone.
