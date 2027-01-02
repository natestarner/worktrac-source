---
paths:
  - "backend/src/main/java/com/worktrac/backend/user/**"
  - "backend/src/main/java/com/worktrac/backend/account/AccountDelet*.java"
  - "backend/src/main/java/com/worktrac/backend/email/**"
  - "backend/src/main/java/com/worktrac/backend/emaildelivery/**"
  - "backend/src/main/java/com/worktrac/backend/registrationaudit/**"
  - "backend/src/main/java/com/worktrac/backend/outbox/**"
  - "backend/src/main/java/com/worktrac/backend/config/**"
  - "backend/src/main/java/com/worktrac/backend/common/**"
  - "backend/src/main/resources/templates/email/**"
---

# Registration & email-pipeline invariants

Each rule's full story and tests are under the same heading in
`docs/architecture/registration-reference.md`: **read that section before changing what a rule
protects.** Tokens, login shapes and invites: `auth-sessions.md`.

## Password reset is deliberately non-enumerating

An email with no account gets the same 200, body and **rate-limit use** as a real one:
`checkSendAllowed` runs before `existsByEmail`. No new message may tell them apart. Codes per
address are limited too (`PasswordResetRateLimiter`), counted for unknown addresses as well.
A refused code has ONE answer whatever the reason, and a resend too soon is a silent 200: a code exists only where
there is an account, so any difference tells, the time it takes included: hash first, look afterwards.

## A sign-up code confirms one form

- `register` answers with a `signUpKey` and `confirm-email` takes it back (`SignUpKey`): a key from an
  earlier form for the same address is a 409, told only after the right code. A missing key is an app
  build older than 2.5 and still confirms.
- The per-IP check runs before `existsByEmail`, so asking counts like sending.

## The email pipeline never silently swallows a task

- **Every email goes through the transactional outbox**: a synchronous `@EventListener` writes a row
  inside the publisher's transaction. **Never send from a request, a listener or an `afterCommit`
  hook.** Failure must never look like "it never ran"
  (`docs/incidents/2026-08-01-email-blind-spots-and-delete-timeout.md`).
- One row = one email. A handler's name is stored on the row: add a new name, keep the old until it
  drains. Delivery is at-least-once. FAILED is recorded once, after the last attempt.
- `RegistrationDispatchWatchdog`'s grace must outlast the retry schedule. Keep `CallerRunsPolicy`.
- Isolate the send from its audit write (`recordSafely`). `RegistrationAuditService.record` and
  `ContactAlertStatusService` stay **`REQUIRES_NEW`**.
- `ADMIN_ALERT_FAILED` is never `ALERTABLE` (it would recurse).
- `sendAdminAlert` is plain text, with CR/LF stripped from the subject. No template.
- **The no-op recipient patterns in `application-local.yml` and `application-lower.yml` copy
  `ADMIN_EMAILS`** (also in the deploy repo's configs): change them together. Production sets none.

### Two levels of email truth

- **Send accepted** (`EmailService.send`). **⚠️ Once ACS accepts a send, never throw**: throwing resends
  it. Use `waitUntil`, never `waitForCompletion(timeout)`; unconfirmed records
  `EMAIL_SEND_UNCONFIRMED`
  (`docs/incidents/2026-11-12-acs-slow-confirmation-resent-accepted-email.md`).
- **Delivered** arrives later through Event Grid, matched by `messageId`, its key compared in constant
  time. Each environment needs its own subscription.
- Failure events carry the real reason.

## Security emails

- **Published only on the success path, inside the change's transaction.** Wrong-password branches
  commit, so publishing before the check would email every guess.
- **The remedy differs**: a new connection says disconnect it, then change the password; the rest point
  at Forgot password. Plain text, UTC, no link but "Open Huddle".
- Their `_FAILED` types are `ALERTABLE`. Event times are epoch millis, not `Instant`.
- An approved AI app emails its login the same way (`ai-connector.md`).
- **Deleting a household emails every login**: collect addresses BEFORE the deletes, ask `loginRemains`
  AFTER. Only the deleter hears about billing; an App Store plan is still billing. No "Open Huddle" for
  a login that's gone.

## Changing a login's email (`EmailChangeService`; `docs/architecture/change-email.md`)

- Nothing changes until the code sent to the NEW address is entered. A missing password is a 403 costing
  no attempt; a wrong one counts. Never 401.
- **Confirming bumps `token_version` and returns a replacement session.**
- A taken address gets ONE 409 sentence, at start and again at confirm; an admin address gets the same.
- **The old address's "This wasn't me" link is the one deliberate exception to "no link but Open
  Huddle".** One 403 for every failure. Using it retires **every** live link on the login, and its
  attempt ceiling needs `noRollbackFor`.
- Stripe's customer email follows only while it still equals the old address.

## Registration records

- Every step is a `RegistrationEvent`. Read the request with `WebUtils.getNativeRequest`, not
  `instanceof`.
- **Refusal rows are capped (`REFUSALS`); real outcomes never are.** Never add a type a real person's
  outcome depends on.
- Kept 90 days, and blanked when the login is deleted, as the privacy policy says. An email to a login
  the same change deleted is audited without its address.

## Templates and defaults

- HTML-escape every name, the button's label included. **No CSS `transform`** (Gmail strips it).
- **Every email is `frame.html` around a body, and none scrolls sideways**: no fixed width in it, nothing
  `nowrap` but each half of a code, no layout in `<style>`. A new email joins `EveryEmailTest`.
- **A CTA with its own path builds on `EmailService.appOrigin`**, never `appUrl`, which already has one.
- **The default account name (`"{name}'s Household"`) is the server's.** Sign up doesn't ask for one, except from
  a Pro arrival (`RegisterPage.jsx`), which sends "'s Account". Renaming is `PUT /api/account/name`, from Profile.
- "Change email" on the confirm screen must not contain "Start over".
