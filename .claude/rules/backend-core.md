---
paths:
  - "backend/src/main/java/**"
---

# Backend invariants

Applies to all backend production code. Each rule's full story and tests are under the same heading in
`docs/architecture/backend-reference.md`: **read that section before changing what a rule protects.**
Who may do what: `backend-access.md`. History sync and stats queries: `backend-history.md`.

Style: Java, 4-space indentation, Spring Boot conventions.

## Each person's data stays separate

- **Every workout query filters by the active person**, and account scoping goes through
  `CurrentUser.accountId()`. The only cross-account reads are the admin portal and routines and programs shared by
  link or Explore, which return `SharedRoutineDto` and nothing else. Anything else is a bug.
- **Being in the account isn't enough.** Services take an `AccountAccess` parameter:
  `requireVisiblePerson` for reads, `requireWritablePerson` for writes. Not visible is **404**; visible
  but not writable is **403**.
- **⚠️ An endpoint keyed on a CHILD id (set, session, note) still needs a person guard**, idempotency
  lookups included.
- **Ask for a permission, never a role.** `AccountRole.permissions()` is the only place a role becomes
  authority. Every `/api/**` handler carries `@RequiresPermission`.
- **Every route taking an exercise id goes through `ExerciseVisibility`**; anything else is a 404.

## Errors and durability

- **`GlobalExceptionHandler` answers every failure honestly.** An escaped exception becomes a 401, which
  signs people out (`docs/incidents/2026-07-27-db-outage-forced-logout.md`). **That includes one thrown
  in `JwtAuthenticationFilter`**, before any controller: it hands failures to the same handler, so a busy
  database is a 503 (`PoolExhaustedErrorResponseTest`).
- **⚠️ On an authenticated route, `UnauthorizedException` (401) means only "this token is invalid".** For
  a wrong second credential use `ForbiddenException`
  (`docs/incidents/2026-09-09-change-password-wrong-current-signs-out.md`).
- **A 4xx on an offline-capable write permanently discards it.** Reject only the impossible; interpret
  merely stale payloads (`WorkoutSetService#resolveMeasure`). Online-gated writes are exempt.

## Time and logs

- Use the injected `Clock`, **never `Instant.now()`**.
- `RequestDiagnosticsFilter` runs first and puts `cid` and `client` in the MDC (`uid` follows), printed
  by `logging.pattern.level`. **No `logback-spring.xml`**, clear the MDC in a `finally`, sanitize the
  ids. They don't reach `@Async`.

## Configuration

- CORS lives in `CorsConfig.java`, registered per path. No `@CrossOrigin`.
- `ddl-auto` is only ever `validate`; schema changes are migrations.
- **`server.forward-headers-strategy` stays `none`.** Client IPs come only from
  `ClientIpResolver.resolveClientIp` (the last hop)
  (`docs/incidents/2026-08-31-xff-spoofing-bypassed-per-ip-rate-limits.md`).

## Several replicas

- **A read the app makes on opening is also in `FirstOpenWarmup`**, which runs them before a new version takes
  traffic. Real people only, never a made-up one; `FirstOpenWarmupTest` fails on a missing one.
- **Every `@Scheduled` method has `@SchedulerLock`**, or `@RunsOnEveryReplica("why")`.
  `lockAtLeastFor` ≤ `lockAtMostFor`. Never delete a `shedlock` row; expire it.
- **Access changes go through `AccountAccessService.invalidate*`**, which tells the other replicas. A
  token newer than the cached entry re-reads; it is never refused.

## Database

- **`READ_COMMITTED_SNAPSHOT` is ON** in Azure and local dev (`scripts/db.sh`), but NOT in shared
  integration-test databases: a test relying on it turns it on.
- **A connection is held only for its transaction**, never until the answer is sent (`handling_mode` in
  `application.yml`, `ConnectionReturnedBeforeAnswerTest`).
- **No backend retry for deadlocks**: the outbox replays a 500.
- **Never bind an id list that grows with history** (2,100-parameter limit). Key on the owner.
- **Lists load associations in their own queries**, never one SELECT per row.
- Ordering by a timestamp needs an id tie-break.
