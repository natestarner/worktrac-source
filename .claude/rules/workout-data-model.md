---
paths:
  - "backend/src/main/java/com/worktrac/backend/workoutset/**"
  - "backend/src/main/java/com/worktrac/backend/workoutsession/**"
  - "backend/src/main/java/com/worktrac/backend/sessionexercisenote/**"
  - "backend/src/main/java/com/worktrac/backend/exercise/**"
  - "backend/src/main/java/com/worktrac/backend/stats/**"
---

# Workout data model invariants

Each rule's full story and tests are under the same heading in
`docs/architecture/data-model-reference.md`: **read that section before changing what a rule
protects.** Library content (muscles, videos, aliases, pictures): `exercise-library.md`. Routines, runs,
targets, sharing: `routines.md`.

## `workout_sets.rest_seconds`

Written by `WorkoutSetService` (`logLiveSet` / `logSetIntoSession` / `computeRestSeconds`).

- **Null unless logged through `POST /api/people/{personId}/live-sets`.** `POST
  /api/sessions/{sessionId}/sets` always stores null. **Gate on the endpoint, not on `manual`**, which
  misses a live session resumed later through History's Edit.
- Null for an exercise's first set in a session. Otherwise the gap to the latest prior set of the
  **same session + same exercise**, computed once at insert.
- Logged time is `clientLoggedAt` when sent, else the injected `Clock`, never `Instant.now()`.
- **Immutable**: no setter; edits and deletes never recompute it.
- CSV import restores the file's value; it never derives one. `unit` also comes from the row.

## Duration exercises (`tracking_type`, `duration_seconds`)

- **`reps` is `0` on a hold, never null** (`CK_workout_sets_duration_reps`).
- **A hold is marked by its exercise's `tracking_type`, NEVER by `reps == 0`** (a failed set).
  Client-side: `durationSeconds != null`.
- `weight` is added load; `0` means bodyweight.
- **`Exercise.trackingType` has no setter**: flipping it would reinterpret logged sets.
- **A hold ranks on seconds alone** (`SetMeasures#comparableValue`, mirrored in `utils/formulas.js`).

### ⚠️ `resolveMeasure` must reject as little as possible

Any 4xx outside `{408, 429}` permanently discards a set that may have waited out an outage in the
outbox. Refuse only impossible payloads. A duration exercise sent `reps > 0` with no
`durationSeconds` stores the reps as seconds (an old cached catalog). **CSV import is deliberately
stricter**; don't align the two.

## Distance (`distance_style`; `distance` + `distance_unit` on a set)

- Optional on a timed set, never a new `tracking_type`. Null or unknown style: no distance.
- **Can never refuse a set**: `SetDistance#of` drops a bad one. On an edit absent keeps it, 0 clears it.
- Stored in the unit entered, never converted. Pace is worked out, never stored.
- Not part of a set's import identity.

## Warm-ups (`workout_sets.warmup`)

- **Counts as a workout, a day and active time, and as nothing else**: not a set, reps, volume, a record, a
  target, a suggestion or a prefill. One predicate: `SetMeasures#isWorkingSet` / `formulas.js#isWorkingSet`.
  Anything new that counts or ranks sets asks it.
- Set by an edit, **and on every set logged at a step in a routine's warm-up** (Nate, 2026-12-28): the app shows it at
  the tap, and `RoutineRunService#attach` reads it off the step for a Watch or an app that doesn't say. Not a
  cool-down's, not one opened from the exercise list, and never a set saved before. Nothing else marks a set by itself.
- **Absent on an edit keeps the mark**, `false` takes it off: older apps and the Watch don't know of it.
- At a warm-up step the warm-ups do the step (`routineProgress.js#countsAt`) and are what the next one starts from
  (`exerciseSummaryFromHistory.js#lastWarmup`).
- Not part of a set's import identity. Huddle never moves a step by itself.

## A workout's time zone (`workout_sessions.time_zone`)

- `started_at` stays UTC; beside it, the device's IANA name **read at the tap and queued with the write**, never at
  replay. Set once at creation. Missing or unknown is null, never a refusal, never a guess or a backfill.
- **Nothing is worked out from it.** Which day a workout counts for is still the viewer's zone (`useViewerZone`).

## Load type (`exercises.load_type`)

A second axis beside `tracking_type`: `external` (default), `bodyweight` or `assisted`.

- `external` / `bodyweight` decide only the Log screen's first set and weight label (`log-entry.md`).
- **`assisted`: the number is HELP, and less is better.** Never weight lifted, never an est. 1RM or a volume record.
  Read it off the set (`isAssisted(set)`), never the exercise's name. Library machines only.
- It HAS a setter (`PUT /api/exercises/{id}/load-type`, gated; library rows refuse).
- Lenient on write: absent or unknown is `external`, never a 400. A create resolving to an existing
  row leaves its load type alone.
- `EXERCISE_KIND_OPTIONS` (the Add screen) stays separate from `MEASURE_OPTIONS`, which writes the
  duplicate suffix.

## Log-set idempotency (`client_key`)

- `findDuplicate` returns the committed set (`isPR = false`), backstopped by a unique filtered index.
- **An edit is never a re-sent create under the same key**: the new payload is ignored. Always
  `EDIT_SET` (`docs/incidents/2026-07-30-editing-queued-offline-set.md`).

## Creating an exercise that already exists returns it, never a 409

`ExerciseService.add` order: **`clientKey`, validate `trackingType`, `(visible, name, trackingType)`,
insert.** Mirrored by `utils/exerciseDuplicates.js`.

- **No 409, no unique index on the name**: a rejected create is discarded with every set queued behind
  its temp id.
- The lookup returns a `List` (duplicates exist): own account first, then lowest id. Case-insensitive.
  Global rows count; other accounts never do.
- Same name with a different measure is a different exercise. Never rename the existing one.

## Which workout a set or an End belongs to

- **By the time it was DONE, never by when it arrived** (`WorkoutSessionService#getOrCreateLiveSession`,
  `#endWorkout`): a phone that was offline sends both late, and an End twice when its answer was lost. Judged
  by arrival, one late workout became five, and an End closed the next workout. `LateSetsTest`.

## Sets and workouts from a timed routine

- **A review's set goes into the RUN's workout, never "the live one"**
  (`WorkoutSessionService#sessionForRoutineSet`): the run's workout if within AUTOCLOSE; else the live
  one unless the set is from before it began; else a new one at the set's time. A run's set outside
  that window stays outside the run. `TimedRoutineSaveTest` pins each branch.
- **A workout that a TIMED routine's set opens starts at the routine's start**, which the set names
  (`startOfNew`): the Watch sends no start, and its workouts were saved short. Only a start before the set,
  within AUTOCLOSE of it and after the workout before it. A workout that exists never moves, and a
  self-paced routine's still starts at its first set.
- **`routineRun` on a set can never refuse the set**: drop the bad part, keep the set. Live sets only.
- **Set columns, each with one meaning:** `elapsed_seconds` (time a REP step took, never a hold's),
  `clock_timed` (a Countdown ended the hold; ranks normally), `weight_not_recorded` and
  `reps_not_recorded` (unknown, stored as 0; rank for nothing, add no volume, never drawn as 0).
  `SetMeasures` and `formulas.js` mirror each other (`shared/record-rules/set-measures-cases.json`).
- **A new mapped column on `WorkoutSet` or `WorkoutSession` needs a migration covering it in the
  indexes** (`StatsCostTest`, `HistorySyncCostTest`).

## Ending a workout

- Ending keeps the device's tap time (`endedAt`), clamped between the start and now.
- An end can be corrected later (`PATCH /api/sessions/{id}`): only the end moves. Refused before the
  start, in the future, over 24 hours long, or while in progress. **Never infer an end from the last
  set.**

## The import stamp (`import_batch_id`)

- **Only a session the import CREATED is stamped**, or undo would delete an existing workout.
- **Every undo query is scoped by person AND batch** (`ImportUndoTest`).
- An import writes through `ImportRowWriter`, never `saveAll` (one trip a row), and holds the person's lock.
  A new column on a set or workout that a file carries goes in its INSERT too.
- The foreign keys stay `NO ACTION`. Deletion order is circular, so `AccountDeletionService` **and**
  `TestDataCleanupService` go through `ImportBatchCleanup`.

## Personalization

- **Two notes, never conflated:** the persistent note (`person_exercise.note`) and the session note
  (`session_exercise_notes`). A blank save deletes the row.
- **Two tag writers that must disagree:** `setTags` replaces; `applyImportedPersonalization` unions,
  writes a note only where there is none, and never clears a favorite.
- **Every personalization type must put the exercise in the picker** (`listForPerson`). For a new field
  ask: if someone does only this, will they see it again?
  (`docs/incidents/2026-08-05-exercise-personalization-picker-gap.md`)
