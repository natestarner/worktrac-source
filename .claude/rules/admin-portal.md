---
paths:
  - "backend/src/main/java/com/worktrac/backend/admin/**"
  - "frontend/src/routes/admin/**"
  - "frontend/src/components/admin/**"
  - "backend/src/main/java/com/worktrac/backend/activity/**"
  - "backend/src/main/java/com/worktrac/backend/pageview/**"
  - "backend/src/main/java/com/worktrac/backend/common/BestEffortWriter.java"
  - "backend/src/main/java/com/worktrac/backend/common/ServerErrorRecorder.java"
  - "backend/src/main/java/com/worktrac/backend/ratelimit/PageViewRateLimiter.java"
  - "frontend/src/lib/pageNames.js"
  - "frontend/src/lib/native/pageViews.js"
  - "frontend/src/components/shared/PageViewBeacon.jsx"
  - "marketing/page-view.js"
---

# Admin portal invariants

Full narrative: `docs/architecture/admin-portal.md`.

## `ADMIN_EMAILS` is the source of truth, not `users.role`

`users.role` (`'USER'`/`'ADMIN'`) is only a cache of the env var, never edited by hand.
Reconciled in exactly two places: `AuthService.login` (promotes **and** demotes, every login) and
`AdminBootstrap` (an `ApplicationRunner` — promotes only, at startup).
`RegistrationService.confirmEmail`'s auto-login deliberately does **not** reconcile.

## Read-only, with exactly six sanctioned exceptions

`/api/admin/**` is gated at the route level (`SecurityConfig` → `hasRole("ADMIN")`), not
per-method. `AdminController`/`AdminService` are the one place in the app that deliberately reads
across every account instead of scoping to `CurrentUser.accountId()`.

Admin DTOs must **never** include `password_hash`, `pending_registrations.code_hash`, or any
hashed value — curate every field added to them.

The six exceptions (any new admin action touching app data needs the same explicit sign-off):

1. `PUT /api/admin/registration-alert-settings` — alerting *configuration*, not app data.
2. `DELETE /api/admin/test-data` — see below.
3. `POST` / `DELETE /api/admin/accounts/{id}/comp` — granting a household a paid plan. See below.
4. `PUT /api/admin/accounts/{id}/early-access/{feature}` — switching an unreleased feature on for
   one household (V137). Signed off in the timed and family routines plan ("Early access"). See below.
   Family and timed routines were released in 2.0, so today the list it offers is empty until the
   next unreleased feature is added to `EarlyAccessFeature`.

5. `POST` / `DELETE /api/admin/turned-off-videos` (V230) — a YouTube video nobody can use in Huddle.
6. `PUT /api/admin/accounts/{id}/sharing` (V231) — a household's sharing off or on. Both signed off in the
   how-to videos plan (Nate, 2026-12-28): the answer to a report. Neither deletes anything, and both can be undone.

**Keep a new admin route on `AdminController`.** Both admin controllers are on
`HandlerPermissionCoverageTest`'s exempt list by class name, so a route on a *new* class fails the
build until it is listed there — and the reason it can be exempt at all is the route-level gate
above. `TestDataAdminController` is separate only because it needs `@Profile` gating.

## Usage, Pages and Errors: what the portal records about the app's use

The Accounts/People/Logins/Overview usage columns and the Pages and Errors tabs. Reasoning:
`docs/architecture/admin-portal.md`. Three small records, each decided by Nate on 2026-11-30:

| Record | Grain | Written by | Kept |
|---|---|---|---|
| `login_activity_days` (V112) | a login used Huddle on a UTC day, on a platform | `LoginActivityRecorder`, from `JwtAuthenticationFilter` | 400 days |
| `page_view_days` (V114) | an anonymous count per page per day (+ referrer host, website only) | `PageViewCounter`, from `POST /public/page-views` | 400 days |
| `server_errors` (V113) | one row per 5xx a request was answered with | `ServerErrorRecorder`, from `GlobalExceptionHandler` | 30 days |

- **⚠️ Never per-account page tracking.** Declined explicitly: the privacy policy doesn't list it,
  it would include children's sign-ins, and it would change the App Store privacy label. Activity is
  a DAY per login (covered as "Operational records: timestamps"); page counts carry no account,
  login, IP, cookie or device id (`AdminAuthorizationTest` asserts `page_view_days` has exactly its
  five columns). The privacy policy's "Anonymous page counts" line describes exactly this; change
  them together.
- **⚠️ The App Store app sends no page counts** (`lib/native/pageViews.js`'s native branch), so its
  privacy label ("no usage data") stays true. Sending them from the app means a new label answer and
  a `PrivacyInfo.xcprivacy` entry first.
- **⚠️ Recording must never slow or fail the request it observes.** All three write through
  `common/BestEffortWriter`: one background thread per recorder, a bounded queue, and a 5-minute
  pause after a DB failure. It is the one mechanism for that job; don't make a write synchronous
  "for simplicity" and don't add a second off-thread writer. What it drops is named: a full queue,
  a failed write, a shutdown. A recorder that remembers "already written" passes `onDropped`
  (`LoginActivityRecorder` releases the day's claim so the next request retries).
  **A constraint refusal (`DataIntegrityViolationException`, other than a duplicate key) drops
  that one row, pauses nothing and calls no `onDropped`**: it says nothing about the database's
  health, and the same row would be refused again. One login deleted mid-request (the FK to
  `users`) used to stop every login's activity for five minutes.
  `LoginActivityRecorderTest#aConstraintRefusalDropsThatRowOnlyAndPausesNothing`.
- **Errors are capped at `ServerErrorRecorder.PER_MINUTE` (60) per replica**, so an outage keeps a
  sample, not thousands of rows. Only 5xx: a 4xx is the caller's mistake. A database that is fully
  down cannot be recorded (recording is a write); the Azure alerts cover that. No stack trace and
  no query string: the route has ids replaced by `{id}`, and the correlation id finds the rest in
  the container log.
- **`/public/page-views` sits outside `/api` on purpose**: CORS is registered for `/api/**` from
  `CORS_ALLOWED_ORIGINS`, and a `text/plain` beacon needs no grant if no CORS config claims its
  path. Don't move it under `/api` (the marketing origin would need adding to both deploy
  environments) and don't give it a CORS registration. It answers 204 to everything, counts only
  `PagePaths` (keep it in step with `frontend/src/lib/pageNames.js`), is rate-limited per IP and
  globally (`PageViewRateLimiter`; the IP is never stored), and ignores self-declared crawlers.
  It is the third permitAll POST that isn't a webhook, and on `HandlerPermissionCoverageTest`'s
  exempt list for that reason.
- **⚠️ A referrer is kept by NAME only for a listed site** (`PagePaths.REFERRERS`, plus Google's
  country domains); every other host is stored as `other`. The referrer is whatever the caller
  sends, so keyed by host it let spam invent a row per host (kept 400 days) and a line in the
  top-referrers list. Add a site to the list when it starts sending real visitors; don't go back
  to storing the raw host. `PagePathsTest`, `AdminAuthorizationTest#anUnlistedReferrerIsCountedAsOther`.
- **⚠️ Only a true 5xx reaches `server_errors`.** Spring's own request failures (an unparseable
  Content-Type, the wrong method, an unknown path, a missing parameter: anything implementing
  `ErrorResponse` with a 4xx) answer their own status from `GlobalExceptionHandler`'s catch-all and
  record nothing. They used to become a 500 and a row each, so a script POSTing a bad Content-Type
  to `/public/page-views` could fill the Errors tab and bury real failures.
  `AdminAuthorizationTest#aMalformedRequestAnswersItsOwn4xxAndIsNotRecordedAsAServerError` (red
  against the old handler).
- **⚠️ The Exercises tab never sends a name fewer than `WantedExercises.MINIMUM_HOUSEHOLDS` (3) households added, nor
  who added any.** They are words people typed for themselves. The minimum is the server's, after spellings are grouped.
  The privacy policy's "Why we collect it" names this count ("which exercises people add themselves"); change them together.
  `AdminAuthorizationTest#anExercisePeopleAddedShowsOnlyOnceThreeHouseholdsWantIt`.
- `login_activity_days` cascades with `users`, like `user_identities` (V103). `server_errors.user_id`
  deliberately has no FK. `UsageDataRetention` (ShedLocked) prunes all three daily.
- **`AdminUsageRepository` / `AdminObservabilityRepository` answer each question with one grouped
  statement**, never a lookup per row. `users.password_hash` is read only as `IS NOT NULL`;
  Apple/Google subjects never leave the server (`AdminAuthorizationTest#usageNumbers…`).

## Granting a paid plan (`CompGrantService`) — exception #3

Reasoning and the reversal it represents: `docs/architecture/billing.md`. Invariants that must hold:

- **⚠️ The acting admin comes from `CurrentUser`, never from the request body.** `AdminCompRequest`
  carries the tier, the band and the note — and deliberately no actor field, no account id and no
  `comped` flag. An audit trail a caller can write their own name into is not one.
  `AdminAuthorizationTest#theAuditTrailNamesTheAuthenticatedAdminAndIgnoresASelfReportedOne` sends
  a spoofed `actorEmail` and is what should start failing if such a field is ever added.
- **Every grant and revoke writes a `billing_events` row** (`COMP_GRANTED` / `COMP_REVOKED`) naming
  that admin. The audit trail is what makes this capability accountable rather than merely gated,
  and it is what replaced the record a deploy used to leave behind.
- **⚠️ A comp does not stop the money**, so granting one to a household with a live Stripe
  subscription is a **409**, never a warning — they would keep being charged for a plan they were
  just given. `AdminAccountDto.compGrantable` is the server's own precomputed answer so the client
  disables the control instead of offering a doomed write (`member-access.md`).
- **That gate asks `isPayingThroughStripe`, not `isEntitled`.** `isEntitled` is true for an
  already-comped row and would latch every comped household out of editing its own grant.
- **No `PlusUpgradedEvent`** — nobody bought anything. `AccountPlanChangedEvent` *is* published
  (per-household `invalidateAccount`), and both directions are asserted.
- `COMPED_EMAILS` and `CompBootstrap` are **retired**. `CompGrantService` is the only production
  writer of `comped` / `comped_plan`.

## Early access (`EarlyAccessService`) — exception #4

A switch per household that turns an unreleased feature on for that household alone, production
included, so a phase can be tried on one household before anyone else sees it. Releasing a feature
turns it on for everyone.

- **The keys are `EarlyAccessFeature`, stored comma-separated in `accounts.early_access`** (V137).
  Releasing one is flipping its `released` flag in the enum, not a migration; a key the build does
  not know (a newer build wrote it, or it was retired) is skipped on read, never a throw, because
  the column is read on every `/me`.
- **`EarlyAccessService.set` is the ONE writer**, and the profile-gated e2e route
  (`POST /api/auth/test/early-access`) goes through it too, so a spec exercises exactly the
  portal's write. The actor is `CurrentUser`'s email (logged), never the request body.
- **`AdminAccountDto.earlyAccess` lists only UNRELEASED features**; `AccountDto.earlyAccess` (the
  app's, on `/me`) lists every feature the household has, released ones included, so the app's
  answer rides in the auth snapshot and holds offline (`frontend/src/utils/earlyAccess.js`).
- **The app only hides; the server refuses.** Every feature behind a switch is refused server-side
  for a household without it (family routines: a 409 in `RoutineService#requireFamilyAllowed`).
  A stale snapshot can at worst offer a control whose save says why it was refused.
- An unknown feature or household is a 404, like every other admin lookup.
  `AdminAuthorizationTest#earlyAccessIsSwitchedPerHouseholdByAnAdminOnly` pins the gate (an
  owner cannot switch their own household), the 404s and the round trip to `/me`.

## Test-data cleanup (`TestDataCleanupService`, `TestDataRetention`)

- **The real safety net is `TestDataAdminController`'s `@Profile({"local", "lower"})`** — these
  routes don't exist as beans outside local/lower, so this can never run in production regardless
  of what the UI hides. Route-level `hasRole('ADMIN')` on top of that.
- **⚠️ Cross-file coupling:** `CURRENT_EMAIL_PATTERN` (`huddle+%@starner.co`) and
  `LEGACY_EMAIL_PATTERN` (`e2e-%@example.com`) are independently-maintained copies of the literal
  the e2e suite generates in `e2e/tests/support/auth.ts`'s `registerHousehold`. **These must always
  change together** — they are not derived from one shared constant. `CURRENT_EMAIL_PATTERN` is
  deliberately broader than the `huddle+e2e-` prefix so it also catches
  `live-email-canary.spec.ts`'s `huddle+livewiretest-...` address.
- **Genuine bulk SQL deletes, not a per-account loop.** Spring Data's derived
  `deleteByAccount_Id`/`deleteByEmailLike` load and remove entities one at a time; once lower had
  hundreds of e2e accounts that exceeded the frontend timeout, and the client timing out does not
  cancel the still-running backend transaction. Use `@Modifying` JPQL deletes
  (`deleteByAccountIdIn`) / `deleteAllByIdInBatch` / native `DELETE TOP(n)`. Order still matters
  for FK reasons. See `docs/incidents/2026-08-01-email-blind-spots-and-delete-timeout.md`.
- **⚠️ A household is test data only when its OWNER's email matches** (`TEST_OWNER_EXISTS`). A test
  login can be a MEMBER of a real household (the member-login specs invite one); matching any role
  deletes the real household. `TestDataCleanupSweepTest#aTestLoginInvitedIntoARealHouseholdNeverTakesThatHouseholdWithIt`
  is red without the condition.
- **⚠️ Never bind a list of every matching id.** Lower held ~170,000 test households on 2026-12-06;
  SQL Server refuses more than 2,100 parameters. Batches of `ACCOUNT_BATCH` (200), one transaction
  each, ids from `SELECT TOP(n)`, and every run time-bounded (40s for the button, which then replies
  `complete: false` + `remainingAccountCount`; 4 min for the sweep). `#moreTestHouseholdsThanOneStatementCanNameAreAllDeleted`
  (2,150 households) is red with the batch above 2,100.
- **⚠️ A new table or column that can hold a household's, person's or login's rows fails
  `#everyTableThatCanHoldTestDataIsAccountedFor`** until it is added to that test's `HANDLED` map
  with how the cleanup handles it (cascade, explicit delete, `REAPABLE` guard, or why it can stay).
  It reads `sys.foreign_keys` and `sys.columns`, so nothing can be missed by forgetting to look.
  If it needs an explicit delete, add it to `deleteHouseholds`/`deleteLogins` in FK order.
- **A test login is deleted only when nothing still points at it** (`REAPABLE`), and a paying
  Stripe sandbox subscription is cancelled through `StripeSubscriptionCanceller`'s after-commit
  outbox, like an ordinary account deletion.
- **`TestDataRetention` is `@Profile("lower")` ONLY** (`TestDataAdminControllerProfileTest`). It
  deletes test data older than **14 days** (Nate's call: a long-running test must keep its data),
  every 30 minutes because lower scales to zero, on its OWN thread because the scheduler's one
  thread also runs the ~2s access-invalidation replay, resting between batches as long as each
  took. Don't move it to a nightly cron, onto the scheduler thread, or into production.
- **Preview before delete** — `GET /api/admin/test-data/preview` returns the same DTO the `DELETE`
  does, so the confirm dialog shows exactly what's about to go. Deliberate choice over a plain
  "are you sure?".

## Frontend

- `AdminRoute` redirects a non-admin (even if authenticated) to `/app/log` rather than showing an
  access-denied screen, so the portal's existence isn't revealed to ordinary users.
- Standalone `AdminShell` layout under `/admin`, not a tab inside `AppShell`/`TabsNav`.
- `AdminShell` mounts `Toast`/`ConfirmDialog` itself (unlike the rest of `AppShell`'s globals,
  which are workout-specific) — without them, `openConfirm()`/`showToast()` from an admin route
  would update `UIContext` state nothing in the admin tree renders.
