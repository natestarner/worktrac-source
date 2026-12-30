# Auth & Admin Portal Notes

## Auth Notes
- **Password reset (`POST /api/auth/forgot-password`, `/reset-password`,
  `/resend-reset-code`) is deliberately non-enumerating** — see `PasswordResetService.java`.
  Requesting a reset for an email with no account must return the exact same response as a
  registered one: same `200`, same generic body, and it must consume the same rate-limit
  quota (`checkSendAllowed` runs *before* the `existsByEmail` check, not after — gating it
  only on the known-email branch would let an attacker distinguish "known" from "unknown" by
  which emails eventually 429 under repeated requests). Any future change to this flow
  (new error message, a "no account found" UI state, etc.) must preserve that indistinguishability.
- **Registration is fully audited** (`registration_events` table, `V44`,
  `com.worktrac.backend.registrationaudit` package) — see Admin Portal Notes below for what
  this makes visible and how email delivery truth is captured end-to-end.

## Admin Portal Notes
- **`ADMIN_EMAILS` (an env var wired per-environment in the `worktrac-deploy` repo) is the
  real source of truth for who is an admin** — `users.role` (`'USER'`/`'ADMIN'`) is only a
  cache of it, never edited by hand. It's reconciled in two places:
  - `AuthService.login` — promotes or demotes on every login, so removing someone from the
    allowlist takes effect on their next login without a redeploy.
  - `AdminBootstrap` (an `ApplicationRunner`) — promotes any already-registered listed user
    once at startup, so a freshly added `ADMIN_EMAILS` entry doesn't require that person to
    log out and back in first. It never demotes; only login does.
  - `RegistrationService.confirmEmail`'s auto-login does **not** reconcile — a brand-new
    admin-allowlisted registration is still `USER` until their first explicit `/api/auth/login`.
  - The JWT carries the role as a claim (`JwtService`); `JwtAuthenticationFilter` builds the
    Spring Security authority from it. A token minted before this claim existed parses with
    role defaulting to `USER`, not failing closed to `ADMIN` — never invert that default.
- **`/api/admin/**` is gated at the route level** (`SecurityConfig` → `hasRole("ADMIN")`),
  not per-controller-method — `AdminController`/`AdminService` are the one place in the app
  that deliberately reads across every account instead of scoping to
  `CurrentUser.accountId()`. Admin DTOs must never include `password_hash`,
  `pending_registrations.code_hash`, or any hashed value — curate every field added to them.
- **Read-only, with exactly two narrow, sanctioned exceptions** (any future admin action that
  touches app data needs the same explicit sign-off these two got):
  1. `PUT /api/admin/registration-alert-settings` (below) — alerting *configuration*, not
     application data.
  2. `DELETE /api/admin/test-data` (below) — genuinely deletes rows, but only ones matching the
     e2e suite's own exact, unmistakable email pattern; see its own entry for the full safety
     design.
- **Usage numbers (added 2026-11-30): how each household, person and login actually uses Huddle.**
  All read-only, all from data the app already keeps, except one small new record.
  - **Accounts** gained routines, own exercises, check-ins, sign-in methods (how many of the
    household's logins can use a password, Apple and Google: one login can count under several),
    last seen with days active in the last 30, and platforms used in the last 30 days. "Last
    workout" (when a set was last logged) and "Last seen" (when anyone last opened the app) are
    deliberately separate columns: a household that reads its History daily without logging shows
    only in the second.
  - **People** gained sessions, sets, routines, check-ins, last workout, and the login that signs in
    *as* that person (most children have none; they are a profile, not a login).
  - **Logins** (new tab, `GET /api/admin/logins`) is one row per login per household: email,
    household role (MANAGER shown as "Trusted"), the person it signs in as, every sign-in method,
    last seen, platforms, the latest client build (the App Store build is the one that can be months
    behind), custom exercises it added (by creator stamp), and a Locked flag while a lockout is in
    force.
  - **Overview** gained logins seen today / 7 / 30 days and per platform, the sign-in method split,
    the plan mix, and feature adoption as a share of households (made a routine, added an exercise,
    recorded a check-in, more than one login, never logged a workout). It also counts households
    that need a look without scanning Accounts: past due, still entitled but set to end when the
    period does, and comped. One household can be in more than one.
  - **Accounts' Plan column** names the cadence (Monthly / Yearly) and, for Pro, the band
    (Starter, Studio, Practice, Unlimited) plus how full it is. That count is everyone on the
    account but the owner, the same number the household's own billing screen shows, and only
    while Pro is the plan in force. The Billing column shows the Stripe customer id or the store
    subscription id as text, so it can be copied into Stripe or App Store Connect.
  - **The one new record is `login_activity_days` (V112):** one row per login, per UTC day, per
    platform, written by `LoginActivityRecorder` from `JwtAuthenticationFilter`. It is a day, not a
    request log, on purpose. The privacy policy covers "Operational records: timestamps", and Nate
    chose (2026-11-30) not to track which pages each account opens: that would be product analytics
    the policy does not list, would include children's sign-ins, and would change the App Store
    privacy label. Page visits are anonymous per-page counts instead (the Pages tab, below). A
    login in two households counts as active in both, since activity is per login. Rows cascade
    with the user and are pruned after 400 days. "Last seen" is blank for anyone not seen since
    V112 shipped, which is not the same as never.
  - The recorder is built to be invisible to the request it observes: a map lookup on all but the
    day's first request, the insert on `BestEffortWriter`'s thread, a 5-minute pause after a DB
    failure. What it drops (a failed write, a full queue, a shutdown) is a convenience number for
    the admin, never data anybody relies on.
- **The Pages tab (`GET /api/admin/page-views`, added 2026-11-30): anonymous page counts and the
  sign-up funnel.** The marketing site (`marketing/page-view.js`) and the web app
  (`PageViewBeacon` -> `lib/native/pageViews.js`) send one `text/plain` `sendBeacon` per page opened
  to `POST /public/page-views`, which adds one to `page_view_days` (V114) for that page, that day,
  and (website only) the host of another site that linked there. Nothing about the visitor is sent
  or kept: no token, cookie, account, IP or device id. The App Store app sends nothing, so its
  privacy label stays "no usage data". The privacy policy gained an "Anonymous page counts" line.
  - **Pages are route patterns from an allowlist** (`PagePaths.java`, mirrored by
    `frontend/src/lib/pageNames.js`): every exercise's screen is `/app/log/exercise`, so no id
    leaves the device, and a caller cannot invent rows. The admin portal is not counted.
  - **Why `/public`, not `/api`**: CORS is registered for `/api/**` only, from
    `CORS_ALLOWED_ORIGINS`, which doesn't include the marketing site. A `text/plain` beacon needs no
    preflight and reads no response, so a path no CORS config claims needs no grant at all. No deploy
    config changed. The marketing script derives the API host from its own filled `__APP_ORIGIN__`
    (`app.` -> `api.`), so no new placeholder was needed either.
  - **Approximate by nature**: an ad blocker, a dropped beacon or a full write queue loses a count;
    the endpoint is open, so a caller can inflate one within the rate limits (300/hour per IP,
    50,000/hour overall; the IP is only a key in memory). Self-declared crawlers are ignored.
  - **The funnel** (last 30 days): website views, sign-up page views, sign-ups started
    (`REGISTER_STARTED`), households created (`CONFIRM_SUCCESS` + `SOCIAL_SIGN_UP`), and new households
    that logged a workout. The page steps carry no identity, so the funnel is proportions between
    independent counts, not the same people moving through, and the tab says so.
  - **First workout by sign-up month** (added 2026-12-23): of the households that signed up in a month,
    how many logged a workout within 7 days, later, or not at all. Read from `accounts` and
    `workout_sessions`, so it records nothing new and covers every past month. Households still in
    their first 7 days are counted apart and left out of the percentage. A workout counts from when it
    was saved, needs a set, and an import doesn't count, so its "not logged" can be higher than
    Overview's "never logged a workout", which counts any session. Huddle's own households (an admin's,
    or a starner.co owner's) are left out, and the note says how many: on lower that is nearly all of them.
- **The Errors tab (`GET /api/admin/errors`, added 2026-11-30): server failures, kept 30 days.**
  `GlobalExceptionHandler`'s three 5xx handlers (database 503, "service unavailable" 503, the
  unhandled 500) hand each failure to `ServerErrorRecorder`, which writes a `server_errors` row
  (V113) through `BestEffortWriter`: the kind, status, method, route with ids replaced by `{id}`
  (never a query string), exception class, a message cut to 1,000 characters, the correlation id,
  the signed-in login, and the client build. No stack trace: the correlation id finds it, and the
  request's whole trail, in the container log (`docs/azure-read-only-access.md`).
  - **Server-side only, on purpose.** The app's own crash stash (`lib/lastClientError.js`) stays
    "not an error reporting pipeline", and network errors are not reported at all: in an
    offline-first app most of them are expected, and the device is exactly where they can't be sent
    from.
  - **Capped at 60 rows a minute per replica**, so an outage of thousands of identical failures keeps
    a minute's sample; what the cap drops is logged. A database that is completely down can't be
    recorded (recording is a write); the Azure alerts cover that case.
  - The tab groups by kind + endpoint + exception with 24-hour / 7-day / 30-day counts and the latest
    message, then lists the newest 200 one by one.
- **The Videos tab (`GET /api/admin/library-videos`, read-only)** lists every library exercise
  with no how-to video to show: none was ever found, or the daily check (`ExerciseVideoChecker`)
  hid one YouTube says is gone. It is sorted by how many people have ever logged each exercise,
  across every household. That count is the one cross-account number on it, a count and never
  who. Adding a video stays a reviewed CSV plus a migration (`docs/exercise-videos/README.md`).
- **The Exercises tab (`GET /api/admin/wanted-exercises`, `WantedExercises`, read-only, Nate 2026-12-29)** ranks the
  exercises people added as their own by how many households wanted each, with a suggestion: a name for one Huddle has,
  a missing exercise, or too general to be one.
  - **A name shows only once 3 households have added it**, decided on the server; below that only how many names there
    are. These are words people typed for themselves ("Dr. Lee's knee thing"). No household, person or date is sent.
  - Spellings of one name are one row (`ExerciseSearch.Text#isSameNameAs`: plurals, hyphens, word order, one slip in a
    word of five letters or more), under the spelling most households used, never a rarer one.
  - "Has it" is the search's own matching (`ExerciseSearch#withEveryWord`), with whole words only. A name the library
    already answers to is left out: Huddle gained it since, so nothing is left to do.
  - Left out: deleted exercises, Huddle's own households (on lower, nearly all of them), and copies that came with a
    shared routine (`exercise_sources`). A copy added before V229 has no such row and still counts, as does an
    imported exercise.
  - Searches that found nothing are NOT recorded. That would be a new table, and the privacy policy's sentence on AI
    apps says Huddle keeps none of their search words.
- **Turned-off videos (same tab) and a household's Sharing switch (Accounts tab)** are what a report is answered with
  (Nate, 2026-12-28; Apple's rule 1.2 asks for a way to report what other people share, and to act on it). Turning a
  video off hides it wherever it is: a library exercise, a household's own, every copy. Sharing off makes a household's
  links answer 404 and stops it making new ones; copies already added stay with whoever has them.
- **Sign-up records are kept 90 days** (Duet loop 3): `UsageDataRetention` deletes
  `registration_events` older than `app.retention.registration-events-days` (90) every night, and
  deleting a login blanks its rows' email and IP (`RegistrationEventRepository.forgetEmail`) rather
  than deleting them, so the Activity tab's counts for the window stay right. A Signups or
  Activity figure reaching further back than 90 days reads what is left, which is nothing.
- **Registration observability (`registration_events` table, `V44__create_registration_events.sql`,
  `com.worktrac.backend.registrationaudit` package) — added 2026-07-31 after a production
  registration silently failed with zero trace anywhere.** Every step of the registration
  lifecycle — form submitted, duplicate/rate-limited/locked/expired/wrong-code, confirmed +
  account created, and the email outcome — is persisted as a `RegistrationEvent`
  (`RegistrationAuditService.record`, called from `RegistrationService` and
  `RegistrationEmailEventListener`). `REQUIRES_NEW` on `record()` is load-bearing: several
  failure branches record-then-throw from a transaction that is NOT `noRollbackFor`-exempted
  (unlike `confirmEmail`'s wrong-code branch), so without its own independent transaction the
  audit row recording the very failure would be rolled back along with everything else.
  Surfaced in the admin portal's **Activity** tab (full feed, `GET
  /api/admin/registration-events`, with a legend explaining event colors and the send-vs-delivered
  distinction) and folded into the **Pending** tab as a per-row email delivery-status badge +
  expired flag.
  - **A request to `/api/auth/register`/`confirm-email`/`resend-code` that never reaches
    `RegistrationService` at all is also captured**, as `RegistrationEventType.UNEXPECTED_ERROR` —
    a malformed body, a Bean Validation failure, a `DataAccessException`, or anything else
    `GlobalExceptionHandler` had to catch, with the real cause in `detail`. This does **not**
    cover a genuine full outage (DB down / container crashed) — recording an event is itself a
    database write, so if the database is unreachable there's nothing to record with; that class
    of failure is only visible via Azure's own Container App log stream. Extracting the email for
    this case needed `WebUtils.getNativeRequest(request, ContentCachingRequestWrapper.class)`, not
    a plain `instanceof` check — confirmed by a real test failure without it: Spring Security
    wraps the request in further layers between `AuthRequestLoggingFilter` (which populates the
    `ContentCachingRequestWrapper` in the first place) and `GlobalExceptionHandler`, so the object
    a `@ExceptionHandler` method actually receives is not that wrapper directly, only something
    wrapping it.
  - **Two levels of email truth, both captured, never conflated:** (1) *send accepted* —
    `EmailService.send` now inspects ACS's own `EmailSendResult.getStatus()`/`getError()`
    instead of discarding it, throwing `EmailSendException` with the real ACS code/message on
    anything but `SUCCEEDED`, and returns the ACS `messageId` on success. (2) *actually
    delivered* — the ACS send being accepted does **not** mean the recipient ever got it; that
    truth arrives later, out of band, via Azure Event Grid's
    `Microsoft.Communication.EmailDeliveryReportReceived` events, ingested by
    `EmailDeliveryWebhookController` (`POST /api/webhooks/email-delivery`,
    `com.worktrac.backend.emaildelivery` package) and correlated back to the original send via
    that same `messageId`. The webhook's `permitAll()` route (`SecurityConfig`) is gated
    instead by a shared-secret query param (`EMAIL_DELIVERY_WEBHOOK_KEY`, wired per-environment
    in `worktrac-deploy` — see `EmailDeliveryWebhookProperties`), since Event Grid is a
    server-to-server caller with no JWT. **Requires an Azure Event Grid subscription on the
    ACS resource pointing at this webhook to actually receive delivery reports** — set up for
    both lower (`worktrac-comms-lower-topic`) and production (`worktrac-comms-prod-topic`,
    added 2026-08-02 alongside the registration-observability feature's promotion to
    production) as of this writing; setup steps recorded in `../worktrac_SDLC_setup_guide.md`
    section 21. A future third environment would need the identical two-step
    `az eventgrid system-topic create` + `az eventgrid system-topic event-subscription create`
    (the dedicated subcommand — the generic `event-subscription create --source-resource-id`
    does not work against this resource type) against its own ACS resource before its
    `EMAIL_DELIVERED`/`EMAIL_BOUNCED`/etc. events would ever arrive.
  - **Every failure event's `detail` carries the real reason**, not just an event-type label:
    ACS error code/message for a send failure, the recipient server's actual SMTP diagnostic
    (`deliveryStatusDetails.statusMessage`, e.g. `"550 5.1.1 mailbox does not exist"`) for a
    delivery failure, and the specific cause (which rate limiter, attempt number, etc.) for a
    flow failure.
  - **Alerting is admin-configurable, not hardcoded** — `registration_alert_settings`
    (single seeded row, `V45__create_registration_alert_settings.sql`), three toggles (new
    registration confirmed / send failure / delivery failure — the latter two default ON,
    confirmed defaults OFF), read/written via `GET`+`PUT
    /api/admin/registration-alert-settings` and the Activity tab's settings panel.
    `AdminAlertEventListener` reacts to a `RegistrationAlertEvent` (published by
    `RegistrationAuditService.record` for the alertable subset of event types) and, if the
    matching toggle is on, emails every `ADMIN_EMAILS` address via
    `EmailService.sendAdminAlert`. An alert-send failure is logged only — there is no
    "alert about a failed alert" escalation.
  - **No admin "resend" action was added, on purpose.** A stuck pending registration isn't a
    real account yet (no `users` row), so re-registering the same email already works —
    `register()` only checks `users`, not `pending_registrations`, and replaces the stale
    pending row with a fresh code. Adding a resend button would have been redundant.
- **The async email-dispatch pipeline itself can never silently swallow a task — see the
  2026-08-01 blind-spots incident below.** `AsyncConfig`'s `emailTaskExecutor` uses
  `CallerRunsPolicy`, not the `ThreadPoolTaskExecutor` default (`AbortPolicy`, which silently
  throws/drops a task when the pool+queue are saturated with nowhere for a `@Async void`
  method's exception to go). `RegistrationEmailEventListener`'s four handlers (verification
  code, registration success, password-reset code, password-reset success — all four now
  covered identically, see below) isolate the SEND attempt from the AUDIT WRITE in separate
  try/catches (`sendAndRecord`/`recordSafely`): a failure while persisting the *SENT* audit row
  itself must never be misreported as the email having failed, since the send may have
  genuinely succeeded — conflating the two would falsely trigger a "send failure" admin alert
  for an email that actually went out. `AdminAlertEventListener` records `ADMIN_ALERT_FAILED`
  (not just a log line) if the alert email itself fails to send — deliberately not in
  `RegistrationAuditService`'s `ALERTABLE` set, since an alert about a failed alert would
  recurse. `RegistrationDispatchWatchdog` (`@Scheduled`, every 5 minutes, `SchedulingConfig`
  enables `@EnableScheduling` app-wide) is the last-resort safety net for failure modes nobody
  has specifically anticipated: it queries for any `REGISTER_STARTED` with no
  `VERIFICATION_EMAIL_SENT`/`FAILED` recorded within a 2-minute grace period and records
  `REGISTRATION_EMAIL_DISPATCH_MISSING` (alertable, reuses the `alertOnSendFailure` toggle) —
  this is what makes "no blind spots" actually true rather than true only for failure modes
  someone thought to `catch`.
  - **Password-reset emails (`PasswordResetService`) get the identical SENT/FAILED audit
    coverage** as registration emails (`PASSWORD_RESET_EMAIL_SENT/FAILED`,
    `PASSWORD_RESET_SUCCESS_EMAIL_SENT/FAILED`) — previously these had zero audit trail at all,
    only a bare `log.error`, which was itself an undiagnosed blind spot in a sibling flow.
- Frontend: `AdminRoute` redirects a non-admin (even if authenticated) to `/app/log` rather
  than showing an access-denied screen, so the portal's existence isn't revealed to ordinary
  users. It's a standalone layout (`AdminShell`) under `/admin`, not a tab inside the
  workout app's `AppShell`/`TabsNav`. Tabs: Overview, Accounts, People, Pending, **Activity**.
  `AdminShell` also mounts `Toast`/`ConfirmDialog` (unlike the rest of `AppShell`'s globals,
  which are workout-specific and irrelevant here) — needed by the test-data cleanup action
  below; without them, `openConfirm()`/`showToast()` called from an admin route would update
  `UIContext` state that nothing in the admin tree ever renders.
- **"Delete all e2e test data" (`DELETE /api/admin/test-data`, `com.worktrac.backend.admin`'s
  `TestDataCleanupService`/`TestDataAdminController`) — the second deliberate exception to the
  read-only-admin-portal rule.** Lets an admin wipe every trace of the Playwright e2e suite's
  own data on demand, from a button on the Activity tab, to clear the noise it leaves in
  Accounts/Pending/Activity.
  - **Identification matches two precise patterns, not a heuristic:** every one of this repo's
    e2e specs creates its test households through exactly one shared helper
    (`e2e/tests/support/auth.ts`'s `registerHousehold`), which always generates emails as
    `huddle+e2e-<timestamp>-<random>@starner.co` — a plus-addressed sub-address of a real mailbox
    the team controls, filed into its own folder by a mail rule on the `huddle+e2e-` prefix.
    **Switched 2026-08-02 from `e2e-<...>@example.com`**: that IANA-reserved (RFC 2606) domain
    could never resolve to a real mailbox, so *every* e2e-generated registration bounced —
    harmless to the app itself, but each bounce still counted against the sending domain's ACS
    reputation, and volume only grows as deploys get more frequent. A genuine user would need to
    both own `huddle@starner.co` and choose to register with this exact synthetic local part, so
    `TestDataCleanupService.CURRENT_EMAIL_PATTERN` (`huddle+%@starner.co`) still can never
    accidentally match a genuine user's account. Deliberately broader than just the `huddle+e2e-` prefix
    (see below) so it also catches `live-email-canary.spec.ts`'s `huddle+livewiretest-...`
    address. `LEGACY_EMAIL_PATTERN` (`e2e-%@example.com`) is retained alongside it so any
    pre-2026-08-02 backlog already sitting in a database can still be cleaned up. **The e2e
    helper's pattern and both of `TestDataCleanupService`'s patterns must always change
    together** — they're independently-maintained copies of the same literal strings, not
    derived from one shared constant.
  - **Real ACS traffic from e2e is now a single, deliberate exception, not every registration.**
    `EmailProperties.e2eNoopRecipientPattern` (a regex, set only in `application-local.yml`/
    `application-lower.yml` — empty, and therefore inert, in production) makes
    `EmailService.send()` skip the real Azure Communication Services call entirely whenever
    every recipient matches it, returning a synthetic `"noop-<uuid>"` messageId instead.
    Everything above that one network call — `RegistrationEmailEventListener`,
    `RegistrationAuditService`, the Activity tab — still runs for real, so a no-op'd send is
    still fully visible in the audit trail as an ordinary `VERIFICATION_EMAIL_SENT`. The
    configured pattern only matches the `huddle+e2e-` prefix (not the whole `huddle+%@starner.co`
    cleanup namespace), so `e2e/tests/live-email-canary.spec.ts`'s `huddle+livewiretest-...`
    address deliberately falls through to a real send every time — the one spec proving the real
    registration → email pipeline still works end to end, since every other spec's registration
    is now free (no real ACS call, no real bounce/reputation exposure). That spec can't just
    check that the UI reached `/app/log` (the verification code is written to a local cache
    synchronously, independent of whether the async send that follows succeeds, fails, or gets
    no-op'd) — it polls a new test-support endpoint, `GET /api/auth/test/email-outcome`
    (`TestSupportController`, gated identically to the existing `pending-code` endpoint), which
    reads the real `VERIFICATION_EMAIL_SENT`/`FAILED` event back from `registration_events`.
  - **Genuine bulk SQL deletes, not a per-account loop — fixed 2026-08-01 after a real lower
    timeout.** An earlier version looped `AccountDeletionService.deleteAccount(Long)` once per
    matching account; Spring Data JPA's derived `deleteByAccount_Id`/`deleteByEmailLike` methods
    (used by that per-account cascade) load and remove every matching entity one at a time
    rather than issuing a single `DELETE` statement, so once lower had accumulated hundreds of
    e2e accounts across repeated deploys' e2e runs, one click took long enough to exceed the
    frontend's request timeout — and the client timing out did **not** cancel the still-running
    backend transaction, whose DB load is suspected to have contributed to the async
    email-dispatch blind spot described above. `deleteAll()` now issues one bulk
    `DELETE ... WHERE account_id IN (...)` (or `email LIKE ...`) per table across every matching
    account at once (`deleteByAccountIdIn` on `PersonRepository`/`ExerciseRepository`/
    `TagRepository`/`UserRepository`, `deleteByEmailLikeBulk` on
    `RegistrationEventRepository`/`PendingRegistrationRepository`, and Spring Data's own
    `deleteAllByIdInBatch` for `accounts`) — order still matters for the same FK reasons as
    `AccountDeletionService` (untouched, still the real single-account self-service-delete
    path). The frontend's `deleteTestData()` call also carries its own longer `timeoutMs`
    (60s vs. the shared 15s default, via `apiClient.delete`'s new options parameter in
    `client.js`) as a second line of defense.
  - **Rewritten 2026-12-06, when lower held ~170,000 test households.** The admin portal's
    Overview took 63s to answer and every load pinned lower's Basic database at 100% CPU for about
    two minutes, so the portal timed out; and the 2026-08-01 bulk delete could no longer clear it.
    It bound every matching account id into one `IN (...)`, and SQL Server refuses a statement with
    more than 2,100 parameters; `account_memberships` still went through a derived (row-at-a-time)
    delete; and all of it was one transaction. The current shape:
    - **A household is test data only when its OWNER's email is a test address.** The old query
      took every account any matching login belonged to, so a test login invited into a real
      household (the member-login specs do exactly that) would have taken the real household with
      it. `TestDataCleanupSweepTest#aTestLoginInvitedIntoARealHouseholdNeverTakesThatHouseholdWithIt`
      fails if the `account_role = 'OWNER'` condition is dropped.
    - **Batches of `ACCOUNT_BATCH` (200) households, each in its own transaction**, ids chosen by a
      `SELECT TOP(200)` so no statement names more than 200. Each committed batch stays done, so an
      interrupted run loses nothing and the next one carries on.
      `#moreTestHouseholdsThanOneStatementCanNameAreAllDeleted` seeds 2,150 households and fails with
      the 2,100-parameter error if the batch is raised above that.
    - **Time-bounded.** A press of the button works for `MANUAL_BUDGET` (40s, inside the client's
      60s), then replies with `complete: false` and `remainingAccountCount`; the toast says how many
      are left and to press again. A second press while a sweep is running is a 409.
    - **Then logins, then the email-keyed tables.** A test login whose household is gone is deleted
      only when nothing still points at it (`REAPABLE`: no membership, AI connection, Contact Us
      message, or exercise/tag/import it created), so a test login that is still a member somewhere
      stays. `registration_events`, `pending_registrations`, `password_reset_codes` and `test_codes`
      are cleared by email in `DELETE TOP(5000)` chunks. The last two were never cleaned before.
    - **No loose threads, checked against the schema itself.**
      `TestDataCleanupSweepTest#everyTableThatCanHoldTestDataIsAccountedFor` reads every foreign key
      and every unconstrained `*account_id` / `*person_id` / `*user_id` / email column from
      `sys.foreign_keys` and `sys.columns`, and fails when one is not in its `HANDLED` list (with how
      the cleanup deals with it) — so a new table that can hold a household's rows fails the build
      until the cleanup is taught about it. `#aFullyUsedTestHouseholdLeavesNoRowBehindAnywhere` fills
      a household through the API (sets, a routine, tags, a custom field, a check-in, a member
      login, a password reset, a Contact Us message) and then scans every such column for a leftover.
    - **A paying Stripe sandbox subscription is cancelled**, through the same after-commit outbox
      as an ordinary account deletion (`StripeSubscriptionCanceller.pendingCancellations` /
      `scheduleCancellation`), so lower's Stripe sandbox stops billing households that no longer
      exist. A lapsed one is left alone.
  - **Lower also sweeps itself: `TestDataRetention`, `@Profile("lower")` only.** Every 30 minutes
    (`fixedDelay`, ShedLocked) it deletes test data **older than 14 days** — two weeks so a
    long-running test (the barrage, a household seeded for a manual test pass) never loses its data
    mid-run; Nate's call. Every 30 minutes rather than at a fixed hour because lower scales to zero,
    and a job only fires while a replica is up. It runs on its own thread, because Spring's scheduler
    has one thread shared with the every-2s access-invalidation replay, and it rests between batches
    for as long as each took, for at most 4 minutes a run, so lower's small database is never pinned
    while e2e runs against it. Locally nothing sweeps: e2e's global teardown cleans up after itself.
    About two weeks of test data therefore always remains on lower (~16,000 households at
    December 2026's ~1,100 a day), which the portal has to be able to show.
  - **The real safety net is `TestDataAdminController`'s `@Profile({"local", "lower"})`** —
    identical two-layer defense to the e2e test-support endpoint (`TestSupportController`): these
    routes don't exist as Spring beans at all outside local/lower, so this can never run in
    production even by mistake, regardless of what the UI does or doesn't hide. Still gated by
    the existing `/api/admin/** → hasRole('ADMIN')` rule in `SecurityConfig` on top of that.
  - **Preview before delete, not just a generic confirm.** `GET
    /api/admin/test-data/preview` returns the same `AdminTestDataPreviewDto` (household,
    registration-event, pending-registration and login counts; the `DELETE` adds how many
    households are left and whether it finished) that the `DELETE` call itself returns, so the Activity tab's button shows the admin exactly what's about to go inside the
    shared global `ConfirmDialog` before they commit — a deliberate, discussed choice over a
    plain "are you sure?".

