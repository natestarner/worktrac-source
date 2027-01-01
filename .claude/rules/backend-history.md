---
paths:
  - "backend/src/main/java/com/worktrac/backend/workoutsession/**"
  - "backend/src/main/java/com/worktrac/backend/workoutset/**"
  - "backend/src/main/java/com/worktrac/backend/sessionexercisenote/**"
  - "backend/src/main/java/com/worktrac/backend/stats/**"
  - "backend/src/main/java/com/worktrac/backend/export/**"
  - "backend/src/main/java/**/*History*.java"
---

# History sync and whole-history queries (backend)

Full story, measurements and tests: `docs/architecture/backend-reference.md`, "Queries must survive
years of history" and "History is synced a month at a time". Narrative:
`docs/architecture/history-sync.md`.

## Whole-history queries cost in proportion to the PERSON

- Guarded by `HistoryScaleTest`, `StatsCostTest`, `HistorySyncCostTest`. Measure with `StatsCostProbe`,
  never local timing.
- Stats set loads name the session's person too, `JOIN FETCH` the session, and have **no `ORDER BY`**
  (sorted in Java). The per-exercise load keeps `OPTION (HASH JOIN)`.
- **A new mapped column on `WorkoutSet` or `WorkoutSession` goes into the covering indexes in a new
  migration.**

## The fingerprint must cover every input

A device trusts a month for as long as its fingerprint matches.

- It is `COUNT` + `SUM(row_version)` per month plus the named exercises' versions, salted with the epoch.
  **Never an app-maintained `updated_at`; `SUM`, not `MAX`.** Hash neither the plan nor the Free floor.
- **⚠️ Bump `HistoryEpoch.FORMAT_VERSION` whenever History's content or shape changes without its rows
  changing**: a new DTO field, a backfill, ordering, rounding.
- **⚠️ A new column or table History reads goes into BOTH computations** (`HistoryFingerprints` and
  `HistoryMonths`). `routine_runs` is the one exception: only what never changes
  is read (name, routine, start, group key, program and week), never its end. Its index carries them all (V236). Its routine
  moves in one place, `RoutineRunRepository.handBack`, which gives those workouts a new `row_version` first.
- **Changed months are built in ONE statement**, their fingerprint from exactly those rows. Don't split
  it.
- Kept months are re-checked after the load; a mismatch is a 503, not a backend retry.
- **A scoped sync includes the month each workout is in NOW** and replies with `scope`.
- A device holding nothing gets one load and no fingerprint queries.
- **⚠️ Keep the join hints, `HistoryPlanSize`'s marker inside the statement and `NO_RUNTIME_FEEDBACK`;
  never `OPTION (RECOMPILE)`**
  (`docs/incidents/2026-09-25-history-full-sync-pegged-lower-db.md`).
- `GET /history` is the same builder, flattened. No second implementation.
- A month is the UTC month of `started_at`, computed by the database. Pass UTC `LocalDateTime`, never
  `java.sql.Timestamp`.
- **Keep the rolling check** (`audit` / `audited`). `History drift:` in the logs means a missing input or
  an unbumped `FORMAT_VERSION`.
- Auto-close is read-only until the next set's write saves it.
