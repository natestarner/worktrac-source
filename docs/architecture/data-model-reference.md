# Workout data model invariants: full reference

The complete reasoning behind the data model rules: what was tried, what broke, who decided and which
test pins it. The short rules that load while editing are in `.claude/rules/`:
`workout-data-model.md`, `exercise-library.md` and `routines.md`. Change a rule there first, then
record the story here. Broader narrative: `data-model.md`.


Full narrative: `docs/architecture/data-model.md`.

## `workout_sets.rest_seconds` (V17)

How long a person rested before a given set. Rule lives in `WorkoutSetService`
(`logLiveSet`/`logSetIntoSession`/`computeRestSeconds`) and `WorkoutSet.java`. Preserve all of:

- **Null unless logged through the live-session endpoint** (`POST /api/people/{personId}/live-sets`
  → `logLiveSet`). Anything through `POST /api/sessions/{sessionId}/sets` (`logSetIntoSession`)
  always gets `null`. **Do not gate this on the session's `manual` flag instead** — `manual` only
  catches the retroactive "Log a past workout" flow and misses an originally-*live* session being
  resumed via History's "Edit" to append a forgotten set days later, which is equally untrustworthy.
  Gating on *which endpoint handled the write* catches both, because `logSetIntoSession` is only
  ever called when the frontend is in explicit "editing a specific existing session" mode
  (see `frontend/src/components/log/ExerciseDetail.jsx`'s `handleLogSet`).
- Null for the first set of an exercise in a session.
- Otherwise computed once at insert time as the gap to the most recent prior set's `created_at`
  for the **same session + same exercise** — scoped by exercise so supersetting doesn't corrupt it.
- "Effective logged time" is the client's `clientLoggedAt` when supplied, else the server `Clock`.
- **Immutable after insert** — `WorkoutSet.restSeconds` has no setter. `editSet` must never touch
  it; deleting/editing a neighbour never recomputes it.
- Computed from the injected `Clock`, never `Instant.now()` (see `RestSecondsTest`).
- **CSV import is a third writer, and it is not an exception to the rule above — it is outside it.**
  `CsvImportService` sets `restSeconds` straight from the file's `Rest (sec)` column via the
  `WorkoutSet` constructor. It neither computes nor recomputes anything: it *restores* a recorded
  fact, exactly as it restores `created_at`. The rule forbids a non-live path *deriving* the value,
  which would be a fabrication; replaying one the app itself wrote is the opposite.
  `unit` is imported the same way — from the row, not `account.defaultUnit` — so a `kg` set stays
  `kg` on an `lb` account. Full reasoning: `docs/architecture/import-export.md`.

## Duration-tracked exercises (`exercises.tracking_type`, `workout_sets.duration_seconds`, V46-V50)

An exercise measures either reps or seconds held. `tracking_type` is `'strength' | 'duration'`;
V46 replaced the never-used `'cardio'` reservation with it.

- **`reps` is `0` on a hold, never null.** A hold genuinely has zero repetitions, and keeping the
  column `NOT NULL` means volume (`weight * reps`), `totalReps` and every weight-based aggregate
  stay correct with no null handling. `CK_workout_sets_duration_reps` enforces the pairing.
- **What marks a row as a hold is its exercise's `tracking_type`, NEVER `reps == 0`** — 0 is also a
  legal strength value (a failed set). Client-side the marker is `durationSeconds != null`.
- **`weight` is unchanged**: added load, `0` = bodyweight. A weight vest needs no new field, and
  `comparableLb`/`bodyweightOnly`/`prSort.isBodyweight` keep their existing meaning.
- **`Exercise.trackingType` has no setter, deliberately.** Flipping it would reinterpret every set
  already logged against that exercise. It is set at construction and `ExerciseService.update`
  (rename) ignores the field.
- **Ranking a hold uses seconds ALONE** (`SetMeasures#comparableValue`, mirrored in
  `utils/formulas.js#comparableValue`). Added load deliberately does not enter it — a load-adjusted
  hold needs the person's bodyweight, which the app doesn't store. "Heaviest load held" is a
  separate record instead, the same shape as `heaviestWeight` beside `bestEst1rm`.

### ⚠️ `resolveMeasure` must reject as little as possible

`shouldRetryWrite` treats any 4xx outside `{408, 429}` as **terminal**, so every rejection in
`WorkoutSetService#resolveMeasure` permanently discards a set that may have sat in the durable
outbox through an entire outage. Only genuinely impossible payloads are refused.

**This reasoning does not transfer to CSV import**, and `CsvImportParser` is deliberately stricter.
The rule exists because a 400 permanently discards a durably-queued write; a synchronous import
rejecting a row costs nothing, because the person still has the file and the preview names the line
it could not read. A per-row error report is strictly better there than lenient coercion. Don't
"align" the two.

One recoverable shape is **accepted**: a duration exercise receiving `reps > 0` with no
`durationSeconds` stores the reps as the duration. That is what a client sends when its cached
exercise catalog predates V50's conversion of `Plank (sec)` / `Side Plank (sec)` (an offline client
holds that cache for its whole outage), and those numbers already *were* seconds. Widening the
rejections here is a data-loss bug, not a strictness improvement.

## Distance (`exercises.distance_style`, `workout_sets.distance` + `distance_unit`, V177-V179)

A run, a ride or a row records how far beside how long. Huddle works out the pace and stores none of it.
The line, agreed with Nate (2026-12-25): what a person can type in seconds. No heart rate, elevation,
routes or calories.

- **It is an optional measure on a timed set, not a third `tracking_type`.** App Store builds and the
  Watch read any other type as weight and reps, so a Run would lose its time there. For the same reason
  a run with no distance is exactly what it was.
- **`distance_style` says how the pace reads**: `pace` (time per mile or kilometer), `speed` (mph or
  km/h, bikes and the elliptical) or `split` (time per 500 m, rowers and ski machines, always meters).
  Null, or a value a build doesn't know, means the exercise takes no distance. Set by migration only.
- **The unit is stored on the set, as weight's is**, and is never converted. There is no preference to
  keep: the Log screen starts from the unit of the exercise's last set, and before that from the
  household's lb or kg.
- **A bad distance never refuses the set** (`SetDistance#of` answers null). A refused set that waited
  in the outbox is lost for good, and the time is still worth having.
- **On an edit, absent means "leave it"; 0 clears it.** Older App Store builds and the Watch edit a
  set without knowing the field, and would otherwise wipe it.
- **Records** (`SetMeasures#distance`, `#speed`, mirrored in `formulas.js`): Longest
  distance and Best pace. Pace counts from 1 mi, 1 km or 500 m, so a sprint to the corner isn't the
  record forever. Distances are compared in meters. A SET with a distance is not also celebrated
  for time or volume, since a farther run would win all of them at once; a run logged as a time alone
  still can be. The first set with a distance is a starting mark (`prDetection.js#isRecordMark`).
- **What can be added later without changing this:** weekly charts, best pace by length, a distance
  target on a routine step (a column there), and reading from Apple Health.

Tests: `SetDistanceTest`, `SetDistanceFlowTest`, `utils/distance.test.js`,
`ExerciseDetail.distance.test.jsx`, `parity-cardio-distance.spec.ts`.

## Warm-ups (`workout_sets.warmup`, V195/V196)

A person logs a warm-up like any set, then taps its number on the Log screen and it becomes a W (Nate,
2026-12-26). In a routine's warm-up the set is one from the start (below). There is no "log a warm-up" button and no question before logging: most people never use this,
and it must cost them nothing.

- **What it counts for.** The workout, the day, streaks, rest and active time are about being there, so a
  warm-up counts. Sets, reps, volume, the muscle map, records, Trends' lifting numbers, a routine's targets
  and its report, "Last time"'s starting numbers and the next set's are about what somebody can lift, so it
  doesn't. A workout of nothing but warm-ups is still a workout: History lists it, the heatmap shades it and
  the recap names its exercise with no sets.
- **It is still shown** wherever sets are listed (the Log rows, "Last time", History), with a W.
- **One predicate on each side**, `SetMeasures#isWorkingSet` and `formulas.js#isWorkingSet`, held together by
  `shared/record-rules/*.json`.
- **Marking is an ordinary edit** (`lib/warmupMark.js` queues an `EDIT_SET` with the set's own numbers), so it
  works on a queued set, on one still saving and with no signal. **On an edit absent means "leave it"**, for distance's reason: an
  installed app or a Watch corrects a set without knowing it is a warm-up. `false` takes the mark off.
- **A record already celebrated is taken back by the mark**, since records are worked out from the sets.
- **Nullable with no backfill, and `HistoryEpoch.FORMAT_VERSION` was not bumped**: every set from before the
  column answers exactly as it did, and marking one writes its row, which moves its month's fingerprint.
- **V196** adds the column to the two covering indexes the stats reads lean on, so they stay covering.
- **Known gap, the same one every edit has:** a mark made with no signal on a set that had ALREADY synced
  shows at once on the exercise, and in "This workout", the recap and Trends once it syncs.
- **A routine's warm-up saves warm-ups** (Nate, 2026-12-28: "any exercise in a routine in a warm up section should be
  denoted as a warm up exercise whenever it is logged/saved"). Timed or self-paced, on the phone, the web and the
  Watch, for each person. Before that they were ordinary sets, so a light warm-up counted toward volume and could
  be the first number filled in next time. Nate was told what it costs and said yes: a run or a row in the warm-up sets
  no record and isn't in Trends, and weekly totals dip once, because sets already saved were left as they are.
  - The app sends `warmup` with the set, so what it showed is what is saved, even if the routine changes before the set
    syncs. Without it the server reads the step's section, which covers installed apps and Watches. Only for the step
    the set names: an exercise opened from the list, that the routine also warms up with, may be the real thing.
  - The mark is where the set starts: a tap on its W takes it off, and it still counts toward the step it was done at.
  - At such a step the Log screen starts from the last warm-ups with that exercise, shows them as "Last time", and
    has no record hint, celebration or suggested weight. With none yet it starts like any other set.
  - The routine's report keeps the numbers of its warm-up steps. Its set count, like every other, leaves them out.
  - The Watch gets the marked sets only for exercises in a warm-up (`watchPlan.js#numbers`) and starts each step from its own
    kind.
- **Left out for now** (Nate, 2026-12-26): planned warm-up sets at an exercise. Someone who wants them adds the
  exercise to the Warm-up section.

Tests: `WarmupFlowTest`, `HistoryFingerprintTest`, `StatsFromHistoryCasesTest`, `ExerciseDetail.warmup.test.jsx`,
`lib/warmup.test.js`, `parity-warmup.spec.ts`, `warmup-while-saving.spec.ts`.

## A workout's time zone (`workout_sessions.time_zone`, V205)

`started_at` is an instant in UTC, which orders workouts and never repeats or skips an hour. It can't say what the
clock on the wall read, or which day it was there. The IANA name of the device's zone beside it can, for good:
the rules for that zone, daylight saving included, are looked up when they are needed. That pair is the usual
advice for an event that has happened (an instant, plus the zone's name; Apple Health keeps the same).

- **The name, never an offset.** `-05:00` is right only until the clocks change.
- **Kept as the device gave it.** `Asia/Calcutta` and `Asia/Kolkata` are both valid; neither is rewritten.
- **Read at the tap, on the device that logs**, and carried in the queued write (`deviceTimeZone()` in
  `utils/datetime.js`; `TimeZone.current` on the Watch). A set replayed hours later in another city still
  says where it was done. A timed routine's review uses the zone the routine started in.
- **The workout's first write decides it, once.** No setter and `updatable = false`: later sets, edits, moving the start
  and resuming all leave it alone, so a flight in the middle changes nothing.
- **It can never refuse a workout.** `WorkoutTimeZone#known` turns a missing, unknown or overlong name into null
  and logs it. An installed app from before 2.5 sends none.
- **Null means "doesn't say".** Workouts from before V205 stay null. Never fill one in from the household, the
  viewer or a neighboring workout: a guess can't be told from a fact later.
- **A workout typed in afterwards** takes the zone of the device it is typed on, because its start was worked out
  from that device's clock. One logged for somebody else takes the logger's.
- **⚠️ Nothing is worked out from it yet.** Days, weeks, streaks and records still use the viewer's zone, the AI
  connector the one chosen at approval, and History's months and the CSV UTC. Using it for any of those moves
  existing workouts between days: that is a decision of its own, for every screen and both calculations at once.
- **It is only in the CSV** (`import-export.md`), not in History or the live session, so `HistoryEpoch` was not
  bumped and no device downloads its History again. V205 leaves existing rows as they were, `row_version` included.
- Both covering indexes on `workout_sessions` include it, because their readers load the whole row.

Tests: `WorkoutTimeZoneTest`, `lib/workoutZone.test.js`, `useViewerZone.test.jsx`, `WatchTests/main.swift`,
`parity-workout-time-zone.spec.ts`.

## How weight applies to an exercise (`exercises.load_type`, V107/V108)

A second axis BESIDE `tracking_type`, never folded into it: `tracking_type` is what you count (reps,
seconds, one day distance); `load_type` is what the weight means. `'external'` (default),
`'bodyweight'` (the number is weight added on top) or `'assisted'` (the number is help, below). A future
value (`'none'` for a run) is one constant, one CHECK and `utils/exerciseLoad.js`.

- **Between `external` and `bodyweight` it decides only the Log screen's first set and the weight box's
  label** (`log-screen.md`). Records, volume and stats read each set's own weight.
- **Unlike `tracking_type` it HAS a setter** (`PUT /api/exercises/{id}/load-type`, gated, the
  muscles endpoint's "who may"; library rows refuse), because it reinterprets nothing logged.
- **Lenient everywhere it is written:** a create is durable, so absent or unknown reads as
  `'external'` (`Exercise.normalizeLoadType`), never a 400. A create that resolves to an existing
  row leaves its load type alone, like the stamp and the muscles.
- **Library rows are classified by V108 from a list Nate reviewed**, which THROWS on an unmatched
  name; `ExerciseLoadTypeTest` pins the bodyweight count. V108 also made every household TIMED
  exercise `'bodyweight'` (Time always meant "added weight"); household rep exercises stayed
  `'external'`, the safe reading of "never asked".
- **The Add exercise screen asks it in the SAME question as the measure** ("Measured in: Weight &
  reps / Bodyweight / Time", `EXERCISE_KIND_OPTIONS`, a radio row each with its examples since
  2026-11-26: as one segmented row the three wrapped and ran together on an iPhone), defaulting to Weight & reps with no guessing from
  the name. That list is deliberately separate from `MEASURE_OPTIONS`, which also writes the
  `(Reps)`/`(Time)` duplicate suffix: Weight & reps and Bodyweight are one movement family.

### Assisted machines (V188/V189)

A counterweight machine lifts part of the person, so 40 lb on it is 40 lb of HELP. Records used to read it as
weight lifted, which made more help a better lift. Nate approved these rules on 2026-12-26:

- **Least help wins, then more reps** (40 × 5 beats 60 × 12). 0 is a set with no help and beats any with some.
  No estimated 1RM: body weight isn't known. `comparableValue` is the help as a negative number, and
  `outranks` breaks a tie on reps.
- **Help is no weight lifted:** no top weight, 0 in every pounds total, and volume counted in reps. There is no
  volume RECORD, because more help makes more reps easy (`canTakeVolumeRecord`).
- The weight box says "Help" and the record "Least help", or "No help" at 0.
- Only the library's Assisted Pull-up Machine and Assisted Dip Machine are marked. A band has no number, so
  Band-Assisted Pull-up stays `'bodyweight'`; a household's own exercises are unchanged, and nothing lets a
  person mark one (`normalizeLoadType` doesn't accept it).
- **Every set says so itself** (`assisted: true` on `SetSummaryDto` and `WorkoutSetDto`), so nothing that ranks
  sets needs the catalog. The device marks the ones the server hasn't seen (`useSessionEntries`, `ExerciseDetail`).
- An app from before this reads the unknown type as `'external'` and the sets as weight, as it always did, so
  it can still celebrate more help until it updates. Nothing wrong is stored: records are worked out, not kept.
- `BestDto.est1rm` still carries a number for those apps, which would print "null lb". Never show it here.

## Log-set idempotency (`workout_sets.client_key`, V40/V41)

- `findDuplicate` returns the already-committed set (with `isPR = false`) instead of inserting a
  second row. Blank/absent key ⇒ no dedup. A unique filtered index backstops the concurrent case.
- **Correcting a set's weight/reps must never be a re-dispatch of its create under the same
  `idempotencyKey`** — `findDuplicate` returns the committed row *ignoring the new payload*, so a
  same-key edit-via-recreate is silently discarded. An edit is always a separate `EDIT_SET` write.
  See `docs/incidents/2026-07-30-editing-queued-offline-set.md`.

## Muscles worked (`muscles`, `exercise_muscles`, V90-V93)

Full narrative: `docs/architecture/data-model.md`, "Muscles worked".

- **A library exercise added by a migration must be described in the same change** (a primary
  muscle at least). `LibraryExerciseMusclesTest` fails otherwise, and also pins the exact count V93
  described, so a later rename of a library row must update that test.
- **The vocabulary changes in three places at once**: a new migration, `shared/muscles/muscles.json`,
  and `frontend/src/utils/muscles.js`. Never edit V91 to add one.
- **Muscles go on `ExerciseDto` only**, resolved once per list call by `ExerciseMuscleResolver`,
  never per row.
- **`exercises.counts_toward_muscles` (V127) is a second question beside the muscles, never a
  muscle label.** 0 for stretches and cardio (78 library rows: V128's 76 plus Jump Rope and
  Battle Ropes): they keep their real muscles for search, filters and the drawing, and their sets
  count as conditioning on the muscle map (`utils/muscleSets.js`). Set by migration only; a
  household exercise takes the default 1 and nothing writes it. On `ExerciseDto` as
  `countsTowardMuscles`; absent (an older cached catalog) reads as true.
  `LibraryExerciseMusclesTest` pins the 78.
- **Never make muscles required on a create.** A custom exercise's muscles are optional, and
  `ExerciseService.add` is a durable write: a 400 for missing or unknown muscles would discard the
  create and every set queued behind its temp id. An unknown code from a newer client is dropped,
  not refused — `ExerciseMuscleWriter` normalises, it never validates.
- **A create writes muscles only on the insert branch.** Like the creator stamp: a replay or a
  duplicate-name match returns the existing row untouched.
- **CSV import writes muscles only onto an exercise it CREATES** (`Primary Muscles` /
  `Secondary Muscles`, by name or code), the insert-branch rule again. An existing exercise, library or
  household, keeps what it has. Export writes every exercise's, by name, as the two columns after `Est. 1RM`.
  `docs/architecture/import-export.md`, "Muscles travel with an exercise the import creates".
- **`PUT /{id}/muscles` is rename's "who may" without rename's 409.** The annotation admits every
  member; `ExerciseService.updateMuscles`'s `mayEditSharedResource` check is what refuses, and only
  `MemberPermissionsTest` notices if it goes.

## How-to videos (`exercise_videos`, V94)

Full narrative: `docs/architecture/data-model.md`, "How-to videos".

- **A library exercise's row arrives by MIGRATION**, generated from a reviewed CSV in
  `docs/exercise-videos/` by `scripts/video-migration.mjs`. No API changes one. `LibraryExerciseVideosTest` fails if the migrated rows differ from the CSVs, so add a
  CSV and regenerate; never hand-write a video migration. That folder's README records how each
  batch was found and checked.
- **An id, never a URL**, on the DTO and in the table (`CK_exercise_videos_video_id`). The client
  builds the only URLs it uses, and the embed page validates the id again.
- **`ExerciseVideoChecker` hides and restores on a DEFINITE answer only** (oEmbed 200 -> active;
  400/401/403/404 -> unavailable). Anything else changes nothing, so a YouTube outage cannot hide
  every video. It never deletes a row.
- **Resolved once per list call** (`ExerciseVideoRepository.forAccount`), like muscles.

## A household's own how-to videos, and what travels with a shared exercise (V228 to V231)

Nate, 2026-12-28: a creator makes an exercise with a how-to video, puts it in a routine and a program and shares it, and
"whenever others add that routine to their account, all of that should function", also after "the creator later updating
it". Before this, a copy got an exercise's name, picture and muscles once, and never a later change.

- **A pasted link is looked up before it is saved** (`POST /api/exercises/video-lookup`), so it can be played first, and
  asked about again on the save, outside any transaction. Kept: the id, the start, the channel's name, and `is_tall`
  (V228). Asked in the `/shorts/` form, because YouTube gives a Short's own shape only there. A members-only video passes
  the look-up although the player refuses it: that is why it is played before Save.
- **Who may**: `EDIT_ANY_SHARED_RESOURCE`, because everyone who has the exercise sees it. Narrower than its picture,
  which whoever added it may change. Free on every plan: YouTube doesn't allow charging to watch.
- **Links, not uploads**, so nothing of anybody's is stored or copied.
- **`exercise_sources` (V229) is a table, not a column on `exercises`**: a column would move every `row_version` and make
  every device read its History again, as for pictures.
  - `follows`: Add made it. An update brings the creator's picture, muscles, load type and video, a removal included.
  - `fills`: the person had it already. Only an empty picture or video is filled, and only by someone who may change it.
    An exercise from before V229 has no row and reads as this.
  - `own`: the person changed it since, so it is theirs. Any change to it but its name does this.
- **What an update says and what it does are one answer** (`ExerciseComparison`), as the steps' are (`RoutineChanges`). An
  exercise's change moves every routine and program that uses it on by one version (`RoutineVersions`), without marking a
  copy as edited.
- **A creator's video that can't be played now is no change**: it may be back tomorrow, and an update must not take a
  working one away.
- **The shared page shows no video**, and `SharedRoutineDto` is as it was: a stranger with a link gets no player.
- **Reports**: "Report this video" is under a video whose row says it came with a share (`video_from_share`), and "Report
  this routine" on the shared page. Both open Contact us filled in. The answers are `turned_off_videos` (V230) and
  `accounts.sharing_off` (V231), both in the admin portal.
- **The AI connector never gets a household's video**, only the library's (`HuddleMcpTools.exerciseInfo`).
- **Left out: YouTube's made-for-kids status.** YouTube asks an app that embeds to look it up and switch tracking off for
  those videos. It needs a Google API key and a stored value; the player is already the no-cookie one, and Huddle keeps
  no record of who played what.

## Search aliases (`exercise_aliases`, V95/V96)

- **Search only.** An alias is never shown as the name, never written to History, and never matched
  by the duplicate-name check on create (that stays on `exercises.name`): creating "Military Press"
  makes a custom exercise rather than silently opening the library row.
- **Library rows, by migration**, matched by exact name; the seed THROWS on a name that matches
  nothing. `LibraryExerciseAliasesTest` refuses an alias that is another library exercise's name or
  sits on two exercises, and pins how many exercises the seed describes.
- **Resolved once per list call** (`ExerciseAliasRepository.byExercise`), like muscles and videos.
- **Client ranking** (`utils/exerciseSearch.js`): name tiers 0-2, alias 3-5, every word across the
  name and aliases together 6 ("seated dumbbell overhead press"), main muscle 7-9, so a name match always
  outranks the rest. History's filter (`matchesSearch`) stays name-only.
- **Plurals, hyphens, spacing and apostrophes don't matter** ("squats", "pullups", "farmers carry"), and
  `db`, `kb`, `bb`, `bw` and the misspelling "dumbell" are read as their words. Until 2.5 "squats" and
  "pushups" found nothing: 583 gym searches put the right exercise in the top five 241 times before, 395
  after. So don't seed an alias only to add a plural or a hyphen. Two traps:
  - A short word without its plural is never looked for inside a longer one, or "abs" finds "Cable".
  - `bb` is replaced as a word first, or it finds every "dumBBell".
- **Words that say how a move is done** ("alternating", "left", "tempo", "weighted") are left out, and `sa`,
  `sl`, `oh` and "flye" are read as words, **only when what was typed finds nothing** (`LOOSE_WORDS`), so a
  search that already works never changes, and "Standing Calf Raise" is still found by its own words. Until
  2.5 every one of 64 YouTube names starting with "alternating" or "alt" found nothing.
- **Three copies of the name and alias tiers**: the app's, the server's (`exercise/ExerciseSearch.java`, for
  the AI connector, which answers where the app's search can't run) and the Watch's
  (`HuddleWatch/ExerciseSearch.swift`). Change them together: `shared/exercise-search/cases.json` is checked
  by `exerciseSearch.test.js`, `ExerciseSearchCasesTest` and `scripts/test-watch-rules.sh`, so a change to
  one copy alone fails that side.

## Exercise thumbnails (`exercise_images`, V110/V111)

Full narrative: `docs/architecture/data-model.md`, "Exercise thumbnails".

- **A KEY per row; a library exercise's arrives by migration.** The client builds the only path it uses,
  `/exercise-images/<key>.webp`, from files in `frontend/public/exercise-images/` (the app bundle),
  and validates the key again (`utils/exerciseImage.js`). Never a URL in the table or on the DTO.
- **A table, not a column on `exercises`, deliberately.** Seeding a column UPDATEs every library row,
  which moves its `row_version`, and History's fingerprint includes the `row_version` of every
  exercise a month names: every device would re-download its whole History once (`backend-core.md`).
- **Every library exercise has one, and every key has its file.** `LibraryExerciseImagesTest` fails
  on an undrawn library exercise, a key with no file, and a file no key uses (each file ships in
  every App Store build). Pins the count (786: 213 from V111, 103 from V118, 144 from V131, 34 from V162, 49 from V167, 173 from V172, 34 from V193, 36 from V213).
- **The images are made outside this repo** (`../huddle-exercise-thumbnails`: `crosswalk.csv`,
  `final/168/`, `tools/finalize.py`). 428 are restyled RepDB drawings, so **the Help screen's
  "Exercise data by RepDB (repdb.co)" link must stay** (RepDB's licence; `HelpTab.test.jsx` pins it),
  and **no RepDB image may be given to an AI image model** as input or reference.
- **Missing is a placeholder, never a hole.** No key (a household exercise nobody chose one for, a
  catalog cached before the field) and a file that fails to load (an installed app older than the key; offline on the web,
  a picture never shown on this device) all draw `ExerciseThumb`'s dumbbell, via its `onError`, never
  a check of connectivity.
- **⚠️ Cached as seen on the web, NEVER precached** (`vite.config.js`: `globIgnores` +
  a `CacheFirst` `runtimeCaching` entry). Precaching the (then) 213 took the service worker's install from 36
  files to 249 and from ~0.3s to ~1.5s locally, and an install is all-or-nothing, so one picture
  failing on a weak signal delayed the WHOLE app's offline cold boot; `offline-durability.spec.ts`'s
  queued-set reload failed every time. The offline placeholder this costs is on `resilience.md`'s
  register. A redrawn picture under the same key reaches cached devices within 30 days
  (`maxAgeSeconds`); give it a new key if it must show at once.

### Pictures on a household's own exercise (2026-12-23)

Nate asked for it: his "strict form barbell squat" should be able to wear the barbell squat's drawing.

- **No migration.** The table always took any exercise id; only the reads were filtered to library
  rows. A choice is a row with a library drawing's key, or a simple icon's. No row means nobody chose.
- **Simple icons** (`icon-dumbbell`, `icon-initials`, ...) are for an exercise no drawing fits. They have
  no file: `ExerciseIconArt` draws them, so they look the same offline. An installed app from before one
  existed looks for its file and falls back to the dumbbell. The list is held in three places to
  `shared/exercise-pictures/icons.json` (`exerciseIcons.test.js`, `CustomExercisePictureTest`).
- **Create** carries the key on the temp row and in the queued write (`parity-custom-exercise-picture`).
  The server IGNORES a key it doesn't know: a 400 would discard the create and every set behind its temp
  id. `ExercisePictures` checks the format before the database does, because SQL Server's `=` ignores
  trailing spaces and the column's CHECK does not, which would be a 500 retried forever.
- **Later**, `PUT /{id}/picture` from the About sheet on the Log screen (`OwnExerciseAboutSheet`): tap the
  picture, then the larger one, with a pencil on its corner. It was a row in Customize until Nate moved it (2026-12-27):
  one place, on the picture itself. Gated, `updateMuscles`' "who may", and it refuses an
  unknown key. It never touches `exercises`, so no `row_version` moves and History is not re-downloaded.
- **The suggestion** is `closestExercises` (`utils/exerciseMatch.js`), shared with `suggestMuscles`,
  which used to ignore equipment and answered "Air Squat" for a barbell squat. Movement words decide
  whether two exercises are related; equipment and variations only choose between related ones.
- **The picker replaces the dialog's contents** rather than stacking a second dialog. The form stays
  mounted and hidden, X and Escape go back to it, and focus returns to what opened the picker.
- **Shared routines carry it**: the shared page sends the key, and Add copies it with the exercise.
- Not in the CSV export, so an import creates the exercise with no picture.

## Library growth: a household's own twin wins in search

When the library gains an exercise a household had already made for itself (V98 onwards), the
picker's search shows the household's row and hides the library one
(`utils/exerciseSearch.js#searchExercises`, case-insensitive like SQL Server). Their row holds their
History. Two identical names cannot be told apart, and "own account first" is the rule creating one
already applies. **Search only**: the server catalogue and the library row are unchanged, and the
library row stays wherever it already is in someone's list. Never merge or rename either row to
"fix" it: both may hold sets.

**Adding library exercises:** a migration for the rows, another for their muscles (raise
`LibraryExerciseMusclesTest`'s count in the same change), one for their aliases, a video CSV, and
one for their images with each file in `frontend/public/exercise-images/` (raise
`LibraryExerciseImagesTest`'s count).
Every name-matched seed must throw on a name that matches nothing.

## Creating an exercise that already exists returns it -- never a 409

`ExerciseService.add` resolves in a fixed order: **`clientKey` -> validate `trackingType` ->
`(visible to account, name, trackingType)` -> insert.** A match on the third step returns the
existing row. The client applies the identical rule before it dispatches
(`utils/exerciseDuplicates.js`); the server is the backstop for what a cache cannot see -- two
devices creating offline, or a create sent against a stale catalog snapshot.

- **Do not express this as a 409, and do not add a unique index on the name.** A definitive 4xx is
  the only thing that ends a durable write's retries (`shouldRetryWrite`), so a rejected create is
  discarded permanently -- together with every set already queued behind it against a temp exercise
  id that would then never resolve. A 200 carrying the existing row is what lets that temp id map
  onto something real.
- **The name lookup returns a `List`, not an `Optional`.** Nothing prevented duplicate names before
  this, so accounts already hold rows that match; a single-result query would throw
  `NonUniqueResultException` on exactly the data this exists to stop growing. Ordering (own account
  before global, then lowest id) is in the query, and mirrors the client's `preferredMatch`.
- **Matching is case-insensitive on both sides.** SQL Server's default collation is, so the client
  lowercases to agree; a case-sensitive client check would let "bench press" through and then
  silently resolve to the existing row on sync.
- **A global (preloaded) exercise counts as a duplicate**, so sets land on the canonical row rather
  than a private fork. The scoping mirrors `findVisibleToAccount`; it must never match across
  accounts.
- **Known gap, accepted:** the server does not apply the client's `(Time)`/`(Reps)` suffix, so two
  devices creating the same name offline with *different* measures still converge to two rows
  sharing a name. It needs a genuine cross-device offline race, it is no worse than the old
  behaviour, and the alternative -- the server renaming what the client asked for -- is worse.

Same-name-different-measure is a *different exercise*, and only the name is disambiguated. Never
rename the existing one to match: it already has sets and PRs against it, and rename is an
online-only write. `V50__convert_seconds_exercises_to_duration.sql` made the same call.

## The import stamp (`import_batch_id`, V53-V55)

`workout_sets`, `workout_sessions` and `session_exercise_notes` each carry a nullable
`import_batch_id`. Null means "logged in the app", which is the honest answer rather than
"unknown". Preserve all of:

- **Only a session the import CREATED is stamped**, never one it appended rows to. Undo deletes
  stamped-and-now-empty sessions, so stamping an appended-to session would delete a workout that
  was already there.
- **Every undo query is scoped by person AND batch.** "Rows with this stamp belong to this person"
  is an app-layer invariant nothing in the schema enforces, and these are deletes. `ImportUndoTest`
  forges the invariant on purpose and requires the delete to refuse anyway.
- **The foreign keys are `NO ACTION` and must stay so.** `workout_sets` already reaches `people` by
  two routes (directly, and via `workout_sessions ON DELETE CASCADE`); a third cascading path is
  the multiple-cascade-path configuration SQL Server rejects outright.
- **That makes the deletion order circular** — sets before batches, batches before people, but
  deleting people is what deletes the sets. `ImportBatchCleanup` resolves it by clearing the stamps
  first and deleting batches second. `AccountDeletionService` **and** `TestDataCleanupService` both
  go through it; the latter runs after every local e2e run, so missing it breaks the whole suite's
  teardown rather than anything that looks like import.

## Exercise notes — two independent features, don't conflate

- **Persistent note** (`person_exercise.note`, V35) — standing per-person reminder, every session.
- **Session note** (`session_exercise_notes`, V36) — scoped to one workout, keyed
  `(session_id, exercise_id)`. Two write paths mirror the live/session split above.
- **Both: a blank/whitespace-only save deletes the row** rather than storing an empty string, so
  "has a note" is testable by row presence alone. Don't special-case empty strings downstream.

## Two tag writers, and they must keep disagreeing

`PersonExerciseService.setTags` **replaces** a person's whole tag set for an exercise — correct for
the tag editor, where the list on screen is the intended end state.
`applyImportedPersonalization` **unions** instead, and likewise writes a note only where there is
none and never clears a favorite.

An import must never remove personalization it didn't put there: the file may be months old, and
the only thing it can honestly claim is what it *contains*, never the absence of anything. Two
writers with different semantics on one relation is exactly what gets "simplified" into one — this
one is deliberate.

## Picker membership — `PersonExerciseService.listForPerson`

**Every** personalization type `PersonExercise` can hold must put the exercise in the person's
picker: favorite, note, tags, custom fields. This has now broken twice (notes, then tags +
custom fields). **Any new per-person personalization field needs the same treatment** — ask "if
someone does only this, with nothing else, will they ever see it again?" Without it the frontend
falls back to the account-wide catalog DTO, which carries none of these fields, and the change is
invisible forever. See `docs/incidents/2026-08-05-exercise-personalization-picker-gap.md`.

**Saving a routine stars nothing** (Nate, 2026-12-26). From V24 until then every exercise a routine was
saved with became a favorite, so Favorites filled up with twenty tiles nobody had chosen. The stars
already there stay: nothing records which were automatic. What that star also did, unnoticed, was carry
another client's exercise to a private client whose routine has it: the catalogue they are sent leaves it
out, and a step whose exercise is on neither list can't open. So for a login that doesn't see the whole
catalogue, `listForPerson` still sends what only their routines have, marked `onlyInRoutines`, and the
picker doesn't draw those. An exercise someone creates is still starred for them.

## `routines.sort_order` (V61/V62) — the person's own arrangement

Routines are listed by `sort_order`, not `created_at`. The old ordering was **oldest first**, which
put the routine someone built first (and most likely abandoned) at the top of both the Routines tab
and the Log picker's quick-start block, and their current program at the bottom.

- **The list's finder (`findListedFor`) fetches every routine's steps and their exercises in its one
  statement**: every caller maps them, and lazily that was a SELECT per routine and per exercise.
  `RoutineListQueryCostTest` requires the same statement count for 2 routines as for 7, and for 1
  family routine as for 7. Add a per-routine read to the list and it fails.
  **Alternatives, circuits and tags are read by the routines' ids** (`RoutineListOrder#listed`). They
  are SUBSELECT collections, which suits one routine, but on the list Hibernate repeats
  `findListedFor`'s whole search inside each of the three. Same number of statements, so the count
  couldn't see it; it doubled the list's database time in 2.5, and
  `theSearchForThePersonsRoutinesRunsOnce` fails if it comes back. The ids are bounded by the
  routines-per-person limit, far below SQL Server's 2,100 parameters.
  **The search itself is two, joined by UNION**: the person's own, and either the household's Family
  routines or (where people can't see each other) the Family routines they made. As ORs of one WHERE, no
  index answers it, and once the tables grew SQL Server scanned `routines`, `routine_exercises` and
  `people` whole for every list (measured with 12,000 routines: 13 ms of database time for a list of six,
  under 3 ms since). The two kinds of household have a statement each: as one with a switch, whichever
  asked first left the other a plan that scanned.
  **Each statement says how to join** (`LOOP JOIN`, and `FORCESEEK` on the table joined to). SQL Server
  keeps the plan it made for whoever asked first, and both mistakes were seen on 2026-12-28. For somebody
  with next to no targets it expected one row and read `routine_step_target_sets` whole; the same plan then
  read it whole 240 times for a list of 30 routines. In lower's Query Store that one statement took 748
  seconds in an hour, and eight phones opening the list waited 21 seconds each. For a long list it went the
  other way and read everybody's alternatives or targets once. The runs count (`tallyByRoutine`) read every
  set the person had ever logged, runs or not, so it seeks by run now.
  `everyStatementReadsOnlyWhatIsInTheList` fills the tables, asks for a short list first and then a long
  one, and fails on any scan.
- **The order is `sort_order`, then `id`** (`findListedFor`). The `id` tiebreak is defensive, and
  it is also a **test hazard**: while a list is still in creation order, `id` ascends in the same
  direction as `sort_order`, so an assertion over a freshly-created list passes just as happily
  against a column stuck at 0. The only case that discriminates is **creating after a reorder** —
  that is what `RoutineControllerTest`'s ordering tests do, and the first drafts of them were
  vacuous without it.
- **Every insert path assigns a position, and a new routine goes on TOP** (Nate, 2026-12-03; it
  appended until then). `create` takes `min - 1` over the whole list (V140's placed rows too); `copy` takes the **target** person's `min - 1`,
  not the source's — easy to miss, because `copy` builds the `Routine` directly rather than going
  through `create`. Positions therefore run negative as routines are added; that is fine, nothing
  reads them but `ORDER BY`, and reorder renumbers from 0.
- **A copy onto the routine's OWN person is renamed, server-side** (`RoutineService.copyName`,
  Nate, 2026-12-04): "Push Day (copy)", then "(copy 2)", "(copy 3)", the first number not already
  taken in that person's list (case-insensitive, as SQL Server compares). A copy of a copy counts on
  from the original ("Push Day (copy) (copy)" never happens), a near-limit name gives up its end,
  never the suffix (`NAME_MAX` 200). A copy to anyone else keeps the name: in their list there is
  nothing to tell it apart from. Done in the service, not the client, so every caller (the app, a
  future AI tool) names it the same way.
- **Reorder takes the person's WHOLE list, and refuses anything else.** `PUT
  /api/people/{personId}/routines/order` requires the id set to match that person's LIST exactly
  (their routines and the family routines they see, V140); a partial or duplicated list is a 400 (`IllegalArgumentException`). A partial list has no
  correct interpretation — the omitted routines would keep positions that now collide — and
  silently renumbering around it is worse than refusing. Terminal 4xx is right here because this is
  an online-gated write with no outbox behind it.
- **It is its own endpoint, not an overload of `update`.** `RoutineRequest` carries `name` +
  `exerciseIds`, so reordering through it would rewrite every routine's exercise membership to move
  one row.
- **`RoutineDto` deliberately does not expose `sortOrder`.** Order is implied by array position;
  widening the DTO would put a new field into every persisted query cache for no gain (the axis-D
  case in `resilience.md`).
- **V62 backfills from `created_at`**, so every existing household saw exactly the order it saw
  before the feature shipped, and nothing moved until someone chose to move it. A migration that
  reordered people's routines as a side effect of shipping reordering would be the worst possible
  introduction to it.

### The reorder UI is a MODE, and the gate is on the way in

`RoutinesTab` swaps the row actions for grip handles behind a `Reorder routines` toggle, holds the
working order as a **local draft**, and commits **one** PUT on `Done` — the same
local-rows-then-save shape as the routine builder's draft (below).

- **A mode, not always-visible handles.** A row already carries Copy to… / Edit / Delete / Start
  routine, and a fifth control is too many on a phone; a mode also gives exactly **one** control to
  `OfflineDisabledWrap` instead of a handle per row.
- **Routine CRUD is Tier-3, so the gate is on opening the mode**, not on `Done`. Refusing at
  `Done`, after someone has arranged a dozen routines, would throw the arrangement away.
- **A failed commit keeps the mode open with the draft intact.** `useGatedMutation` has already
  shown the toast; `run` resolves `undefined` for both an offline refusal and a failed write, which
  is exactly the signal needed. Same call `ImportDataModal` makes by staying open on failure.
- **An unchanged order writes nothing.** Opening the mode and closing it again is not a write, and
  skipping it also stops the gate refusing a no-op offline, which would read as "reordering is
  broken".
- **Switching people abandons the draft.** `RoutinesTab` is not remounted on a person switch, so
  without the reset one person's half-finished arrangement would show on another's list — and
  `Done` would commit it against the wrong `personId`.
- **Reuse the routine builder's dnd-kit setup verbatim** (it has the same one): listeners on the grip handle via
  `setActivatorNodeRef` (never the row — this is a full scrolling tab, so a row-wide activator
  fights every scroll gesture), `POINTER_SENSOR_OPTIONS` hoisted to module scope (`useSensor`
  memoizes on object identity), and hand-rolled arrow keys rather than dnd-kit's `KeyboardSensor`
  (which derives the next slot from measured rects jsdom never lays out).

### The routine builder is a PAGE, and everything on it is the person's draft

Building and editing a routine happen on `RoutineBuilder.jsx` (`/app/routines/new`,
`/app/routines/:id/edit`), with a second screen for adding exercises at `…/add`
(`RoutineExercisePicker.jsx`); routes in `routineRoutes.js`. It replaced `RoutineFormModal`, a
dialog that held the routine, the search and its results in one scrolling panel (Nate, 2026-12-03).

- **Everything on the page is `PERSON_DEFAULTS.routineDraft`** (`routineDraft.js` is its shape and
  every change to it, all pure), never component state. Saving is Tier-3 and not idempotent, so a
  refused save must leave the work where it was -- the `checkInDraft` pairing in `frontend-core.md`.
  It is also what carries the work through the trip to the add screen, a reload, an app switch and
  `tryForceUpdate`'s silent reload, which can land on ANY navigation, that trip included. Only
  what a reload may forget is local: which rows are open, a drag in progress, the save errors.
- **Every change goes through `UPDATE_ROUTINE_DRAFT`, a function of the CURRENT draft**, applied in
  the reducer (two quick changes must each see the other), and an unreadable stored draft
  (`isUsableDraft`) is no draft, never a throw.
- **One draft per person, and one with changes is never replaced without asking.** The Routines
  list shows it ("Unsaved changes", Continue / Discard); New routine or Edit on another routine
  asks first; and the builder sends a route naming a different routine back to the dirty draft's
  own. Continue is not gated: going back to the page is not a write. Deleting the routine a draft
  belongs to clears the draft.
- **Rows are OCCURRENCES with their own keys**, never exercise ids: a routine may repeat an
  exercise. Keys are never reused, and `nextKey` is persisted with the draft.
- **Targets are the active person's OWN, and ride along on every save** (phase 2a,
  `routine_step_targets`). A row's `targetWeight` / `targetReps` / `targetUnit` go back on every
  save and are written as that person's targets alone; dropping them would wipe a trainer's numbers
  on a rename. In an opened step of a self-paced routine their boxes are open, empty and marked "(optional)"
  (Nate, 2027-01-01: behind an Add row people didn't find them, and it has to be obvious that nobody must fill them in); the first
  number typed means three sets -- see "Family routines" below.
- **The add screen picks several, in the order ticked** (`ExerciseSearchResults`' `selected`:
  `aria-pressed` and a numbered mark, the accessible name untouched), and "Add N" appends them in
  that order. Ticks are that screen's own state: Cancel adds nothing. It does NOT focus its field on
  arrival.
- **Every builder screen hides the app's chrome like the Log search** (`AppShell`'s
  `app-shell--searching`, keyed on `builderRouteFromPath`): New, Edit and Add exercises alike, so a
  phone shows the steps rather than the header, person bar, tabs and workout bar (lower test pass,
  2026-12-04; only the add screen did before). "← Routines" is the way out. With no person bar on
  screen, a person switch cannot land mid-build.
- **New routine over an unsaved NEW routine asks** ("Discard changes?"), like Edit on another
  routine; Cancel keeps it for the Unsaved changes card's Continue. The Log tab's "Start a routine"
  list marks a routine with unsaved edits ("Unsaved edits"), because starting it runs the saved one.
- **"Save as a routine"** (Nate, 2026-12-27: "I like this ... In the end workout card?") opens the builder with a
  workout already in it. `workoutDraft.js#draftFromWorkout` makes the draft: each exercise once, in the order it
  was first logged, with how many sets were done, named after `suggestedType` ("Lower body", then "Lower body 2").
  - Self-paced, not the weights and reps. A target stays put, so Log would keep opening at that day's numbers after
    the person had passed them; a step without one fills in last time's.
  - Timed, the weights come along as the person's own targets, one a round where the sets differed: the timed player
    fills in nothing, so the first time through would show no weight that Huddle knows. Never the reps. They sit
    beside the draft's rows (`workoutWeights`), so the Timed switch puts them on and takes them off again, and a
    target somebody typed stands (`routineDraft.js#setDraftTimed`). Nobody else in the household gets them.
  - From the end-workout card ("End and save as a routine") only where no set was logged in a routine, and only
    when the device can list the whole workout (its History loaded). It ends the workout like any End, then
    `SessionBar` opens the builder in place of the household question, the rating ask and the forced update.
  - **"Do it again"** (Nate, 2026-12-27) is the same draft from the Log page's shelf: `DoItAgainPage` draws the last
    workout as the routine it would be, self-paced, with Start and Edit. Start saves it, then starts the saved one, and
    replaces its own page in the history so Back can't save it twice. Edit opens the builder, in every mode.
  - From History, a workout's ⋯, on every workout for whoever may write that person: one done in a routine can
    have had more in it. Always the whole workout, a search or not.
  - An unsaved routine is asked about first (`useOpenBuilder#openDraft`). Cancel keeps the draft, as for any new
    routine: with no signal, saving later is the point.
  - An exercise made offline is in the draft under its device id. The builder swaps in the real one when it
    lands, and Save waits for it (`withSavedExercises`).
  - An exercise deleted since is left out, and a toast names it.
  - `parity-save-as-routine.spec.ts`.
- **Each step shows the exercise's picture** (`ExerciseThumb` at 38px since the compact rows, between grip and
  name, so the row is no taller; Nate, 2026-12-04). **Look exercises up with the CATALOG row
  winning** over the person's own list: a `PersonExerciseDto` carries no `imageKey` and no muscles,
  and letting it win blanked both for every library exercise the person had favorited or logged.
  The own list only fills in an exercise the catalog hasn't brought back yet (`RoutineBuilder.test.jsx`,
  "step pictures", verified red).
- **Equipment is read from the exercise's name** (`utils/exerciseEquipment.js`): there is no
  equipment field. A library exercise whose name doesn't say is in its by-name list, which the
  test checks against the library's picture files.

## Routine runs and stable step ids (phase 1d, V133-V136)

Full narrative: `docs/architecture/data-model.md`, "Routine runs".

- **A routine's steps keep their ids across an edit.** `RoutineService#keepSteps` matches each
  requested row to an existing step by its `id` (the builder sends `RoutineExerciseDto.id` back),
  then an id-less row (a new step, or every row from a build before ids) claims the first unclaimed
  step of the same exercise. It used to clear and rebuild, which gave every step a new id on every
  save. **Never go back to clear-and-rebuild**: the sets logged at a step and the report hang off
  the id. An id that is not this routine's step, or names another exercise, is a new step, never a
  400 (a stale draft would hit it).
- **The DEVICE names a run** (`PERSON_DEFAULTS.routineRun.key`, minted by `startRoutine`), so
  starting a routine needs no connection. Every live set carries `routineRun` on its durable
  variables (`LogSetRequest.routineRun`); the server opens `routine_runs` the first time it sees the
  key (`RoutineRunService#attach`), so a run logged offline is opened by whichever of its sets lands
  first. Ending it is one queued `END_ROUTINE_RUN` (`PUT /routine-runs/{key}/end`), sent by ONE
  watcher in `AppStateProvider` whenever a person's run key goes away. Don't add a second end call
  at a call site.
- **`routineRun` can never refuse a set.** Every problem with it (blank or long key, another
  person's key, a step that is not the routine's, a deleted routine) keeps the set and drops only
  the bad part. A 4xx here would discard a queued set (`resolveMeasure`'s rule). A key race is
  answered like a set-key race (`answeringConcurrentCopies`, `UX_routine_runs_client_key`).
- **Live sets only.** A set added to a past workout (`logSetIntoSession`) joins no run, for the
  same reason it gets no `rest_seconds`. `workout_sets.routine_run_id` is `updatable = false`.
- **Routine and step ids are soft references** (no FK): History outlives a deleted routine or
  step, and the run keeps the routine's NAME. `workout_sessions.routine_name` is the first run's
  name, denormalized so History needs no new table in the fingerprint for it (V135).
- **A set's step is decided on the server** (`RoutineRunService.stepOf`): the step the device names,
  else the routine's first step for that exercise, else 0 (`NOT_IN_ROUTINE`). A routine exercise opened from the
  exercise list instead of its step names no step, and used to count as outside the routine; deciding
  it here fixes installed apps too. A null step means nobody
  knows: a set saved before this (2026-12-23), or one whose step or routine was removed while it waited
  to send. History keeps those with the routine rather than calling them added.
- **Which routine an exercise was done in** is `HistoryEntryDto.routineName` (2026-12-23): the run of its
  first set in a run, unless its step is 0. History groups a workout's exercises by it, the rest under "Also in this
  workout" (`routineRuns.js#groupByRoutine`). `HistoryMonths` reads `routine_runs` for the name, the one
  table it reads that the fingerprint does not cover: a run's name and person are `updatable = false`,
  and `HistoryFingerprintTest` fails if that changes. A workout where a routine was
  started but only other exercises were logged shows them under no heading.
- **An exercise done in two routines of one workout is listed under each** (2026-12-26), with the sets done
  in it: `HistorySessionDto.parts`, sent only for such a workout, and split by `groupByRoutine`. Its entry
  stays whole, because records, volume and "Last time" read an exercise's workout as one. A set in no
  routine stays with the routine the exercise was last done in. The note and the volume record show once.
- **A run that ends with no sets gives its name back.** A timed start names the workout before anything is
  logged, so discarding it left a routine nobody did on the workout. `RoutineRunService.end` renames the
  workout to the first run that has sets in it, or to nothing. A set that arrives after the end (a queued
  write) names it again through `attach`.
- **Ending a workout, like ending a run, keeps the device's tap time** (`endedAt` on
  `POST /sessions/live/end`, kept between the start and now; no body is now, for older builds).
  It was the time the request arrived, so an End queued with no signal stretched History's time
  range and length by however long the device was offline (2a's test pass: "2 min" in
  History, "1 min" on the routine's end sheet). The length on a History card is still the WORKOUT's and
  the routine's end sheet / the report the RUN's: they differ by the gap between Start routine and the
  first set, and by any training after "End routine only". History carries each run's length for a routine's
  page (`HistoryRunDto.seconds`), start to LAST SET: its end is stamped later without a set changing, which
  the fingerprint would miss.
- **A finished workout's end can be corrected afterwards** (`PATCH /api/sessions/{id}` with
  `endedAt`, the Date and time sheet's End field). Only the end moves; the start, the sets and
  `last_activity_at` stay. Refused (it is a gated write, so a 4xx is shown, never discarded): an end
  before the start, in the future, more than 24 hours after the start (`MAX_EDITED_LENGTH`), or on
  a workout still in progress (409). The end may equal the start: that is a past workout with no
  length. The End tap stays the default end; the app never infers one from the last set (#702 was
  closed for that: a set added from History is stamped when it was added, so "the last set" can be
  days after the workout).
- **A run counts as done once it has a set** (`findDoneRuns`, `tallyByRoutine`). The list's
  `timesDone` + `lastRunKey` tell the routine's end sheet whether this run is already counted
  (`utils/routineRuns.js#nthTimeOf`).
- **On Free a routine's RUNS are clamped to the history window; the COUNT never is.** Its page reads them off
  History, already clamped.
  `RoutineRunService#report` filters the runs it shows (lengths, average, step points) by
  `historyFloor`; `timesDone` / `lastDoneAt` (report and `tallyByRoutine`) stay whole-history, or
  the routine's end sheet's "Nth time" would call a 20th run the first (PR detection's rule, `billing.md`).
  `RoutineRunFreeWindowTest`, verified red without the clamp.
- **V136 re-covers V84's indexes** with the new mapped columns (`StatsCostTest`,
  `HistorySyncCostTest`). Add a mapped column to `WorkoutSet` or `WorkoutSession` → a new migration
  covering it.

### Nothing changes while somebody is doing it (`RoutinesInUse`, Jan 1, 2027)

Saving, updating or deleting a routine, or a program with it in, is a **409** while somebody is doing it, and its words say
who ("Ana is doing Push Day now. You can change it once Ana has finished."). Doing it means: a run with no end, at least
one set in it, its workout still open, and something logged within `WorkoutSessionService.AUTOCLOSE`. So a routine opened
and left never blocks anybody, and nothing blocks for longer than a workout can stay open by itself. Whoever can't see the
others is told "Somebody", never a name. A person's own targets, the order of the list and tags aren't held back: they
change no step. The app says it first from what this device knows (`useDoingIt`), and the server's words cover the rest.

Only an End here lets go of the run a device holds, so one whose workout the server closed by itself, or that was ended
on another device, stays behind in `AppStateContext`. `lib/runUnderWay.js` is the one answer to "is it still going", with
the server's rule: something logged, started within the same eight hours, and no answer yet that the workout is over.
Without it (found in 2.7's own review, Jan 1, 2027) a routine walked away from could never be edited again on that
device, and Start on a Thursday opened Monday's steps, already ticked, with no run of Thursday's own.

Nate, 2026-12-31: "look for opportunities to just disallow an action instead of implementing a ton of complexity to
support it. Like updating something while someone is using it as an example."

## Family routines and everyone's own targets (phase 2a, V137-V139)

Full narrative: `docs/architecture/data-model.md`, "Family routines". Plan: the Claude Doc "Huddle:
timed and cardio steps in routines", Phase 2.

- **`routines.is_family` shares a routine with the household; everything personal stays with its
  person.** A family routine is on every person's list in the account, marked with a Family tag and
  placed wherever that person put it (`RoutineRepository#findListedFor`,
  `RoutineListOrder#listFor`; no Family group since Nate, Dec 6), but only where members see each other
  (`AccountAccess.membersSeeEveryone`): on a Pro practice with private clients nothing is shared and
  the switch is refused (409). Runs, sets and targets stay person-scoped, so the person rule holds
  for workout data. The one cross-person read is the routine itself, the same shape as a
  household's own exercises.
- **It belongs to the account's primary person** (`FamilyRoutines`, V175; Nate, 2026-12-25), whoever
  made it and whosever list it was made in. It used to be the selected person's, and removing them
  deleted it for everyone; Huddle never removes the primary person. `share` changes the owner and places
  it on every list; `unshare` gives it to the person whose list it was turned off from; both keep
  everyone's places (`RoutineListOrder#changeOwner`) and touch no target. Its quota counts against that
  owner. Agreed downside: a member in whose list the owner made one can no longer change it.
  - **Who made it is `created_by_user_id`, a separate fact** (`FamilyRoutines#makerOf`: that login's
    person, else the owner). It decides whose name a shared link carries, who may share it, and whose
    reps others are shown.
  - V175 moved the existing ones, data only, in accounts where members see each other. Any left behind
    are moved by `keepBeforeRemoving` when their person is removed. `FamilyRoutineTest`'s `Ownership`
    block runs the migration over old-shape rows.
- **Who changes it is the custom-exercise rule** (`RoutineService#mayChange`): its creator
  (`routines.created_by_user_id`, stamped at construction, never transferred), the owner and
  Trusted logins (`mayEditSharedResource`), or anyone who may write the routine's own person. A
  member's attempt to change steps, name, Family or delete is a **403**; reading it is fine.
  `RoutineDto.editable` is the server's own precomputed answer, so the app never offers what it
  would refuse (`member-access.md`). Pinned by `FamilyRoutineTest` (verified red without the check).
- **`created_by_user_id` is NO ACTION, cleared before a login is deleted** (`AccountDeletionService`,
  `TestDataCleanupService`: `clearCreatorForUsers`), because `assigned_by_user_id` already cascades
  to `users` and SQL Server refuses a second cascade path. A null creator names nobody and is
  changeable by the owner and the routine's own person.
- **`RoutineRequest.family` is a `Boolean`: null means "leave it as it is"**, which is what every
  build before 2a sends. Turning it ON needs `EarlyAccessFeature.FAMILY_ROUTINES` (RELEASED to every household in Huddle 2.0 (`released = true`, free on every plan; Nate, Dec 13); the switch stays as a kill switch)
  and shared visibility (409 otherwise); turning it off never does. A copy is never Family.
- **`routine_step_targets` is the ONE home for targets, on every routine, and `RoutineTargets` the
  one class that writes them (`PersonService.remove`'s cleanup aside)** (creator's, trainer
  programs' and everyone else's). `routine_exercises`' old target columns were copied in once by
  V139. Only `target_reps` is in use again, as the first set of the plan (below); don't read the others. `person_id` is a soft reference
  (no FK: the step cascades, and `people` already reaches routines another way), so
  `PersonService.remove` deletes a removed person's targets itself.
- **The DTO's target is the requesting person's own** (`ownTarget: true`), else on a family routine the first reps of
  the plan and never a weight, which is all a build from before plans reads.
- **A plan's sets and reps (V226, V227; Nate, 2026-12-28: "Yes, show them as the target").** A family member, and
  whoever added a routine or program from a link or Explore, aims for what its maker planned. Before, somebody with no
  targets saw none, and a creator wrote "3 x 8" in the step note.
  - **Where.** `PlanTarget` (a number of sets, and each set's reps or range, one entry where they are alike) on the
    step: `routine_exercises.target_set_count`, `target_reps` and `target_reps_max` for the first set,
    `routine_exercise_sets` for the later ones. A program's week: `program_workout_plan`. On the step, not the maker's
    rows, because the maker may be a login with no targets, or be gone. **No weight column, on purpose.**
  - **What moves it.** Saving the routine, or program, by whoever plans it (`PlanTarget#after`): numbers they now have
    are the plan's, ones they took away leave it, ones they never had are left alone. Never `saveTargets`, a suggested
    weight or "one more rep": those are a person's own progress. A step somebody adds is planned by them.
  - **A copy keeps its creator's plan** under the person's own numbers, until they pass it on: a copy that is Family,
    shared or in a shared program is planned by its owner. Builders say whose it is by comparing
    (`planTargets.js#planBeneath`), so clearing your own shows the creator's again.
  - **Links.** `routines.share_has_targets` says whether a link shows them. A link from before V226, or made by an app
    whose sheet says they stay behind, never starts to: its sharer was told so. The app asks with `?targets=true`. The
    creator can stop sharing and share again, which also offers them to whoever has a copy. A program's link always does.
  - **Updates.** A change in the numbers alone moves `version` (`markPlanChanged`) without marking a copy as edited.
  - **In the app** `utils/planTargets.js` puts them on the step with `planTarget`, and everything downstream reads a
    Target. The exceptions are all about not passing them off as done: Log starts at last time (`openingTarget`), the
    Watch is sent `reps: null` in `aims` where there is one, the timed player keeps them in `target.plan` so the review
    asks (an older follower's too), and nothing offers more than them.
  - A run still records only what was the person's own (`routine_run_targets`).
- **A different target each round (V176, `routine_step_target_sets`).** One row per later round:
  `step_target_id`, `position` (2 and up; "position", not "round", because a self-paced step's sets can
  use the same rows), and a weight, reps, both or neither. Having any is what "different each round"
  means; there is no flag. Cascades from the target.
  - The DTO's `targetSets` lists every round from the first (null: one target for all), and its first
    entry repeats the three target fields, which is all an older build reads.
  - In a save, **null is a build that doesn't know them**: the rounds stay, unless that step's one target
    changed, which is then the target for every round (what that phone shows). `[]` is one target; a list
    is the rounds. The client sends `[]` when they all came out alike.
  - Fetched with the target in one statement (`RoutineStepTargetRepository`), and changed in place by
    position: Hibernate inserts before it deletes, against the unique index.
  - Rounds belong to the routine and targets to each person, so the counts can disagree: a short plan
    carries its last round on, a long one's extra rounds are ignored (`timedSteps.js#roundTargets`).
  - In the draft, the switch going off parks the rounds (`sameTargetSets`) and lowering Rounds hides them;
    both come back until the save. The review parks its weights the same way (`timedReview.js#splitWeight`).
  - Only a Workout step with weight and reps, in a routine that repeats. The AI connector still reads and
    writes round 1.
- **A number of sets (V180, `routine_step_targets.set_count`), for a self-paced step.** Null: no number. In a
  save `targetSetCount` null keeps what is there (a build that doesn't know it) and 0 takes it off; the
  limit is 20. A target may be a number of sets alone. Sets that differ are V176's rows, one per set.
  Turning a routine Timed keeps the number unread, so turning it back loses nothing.
- **A range of reps (V221, `target_reps_max`).** On the four tables that hold a target: `routine_step_targets`,
  `routine_step_target_sets`, `routine_run_targets` and, for a family routine's shared reps, `routine_exercises`.
  `program_workout_targets` (V223) was made with it. `target_reps` stays the bottom of
  it, which is what an older app shows, opens a set at and sends back; it leaves the top as it was unless it changed the
  reps. A top that isn't above the bottom is no range. "Try 162.5 lb" waits for the TOP in every set, then starts at the
  bottom again: climbing the range is what it is for.
- **The target as it was on the day (V181, `routine_run_targets`).** A plan is edited in place, so "did they
  hit it?" can't be asked later without this. `RoutineTargets` copies the person's own targets
  for every step, one row per set planned, once, when the run opens. Written from the start, read by nothing yet: the trainer's
  view of target against actual is paused. ⚠️ An offline workout gets the target the server has when it
  syncs, not the one the phone showed.
  The rows go to the database together (`RoutineRunTargetWriter`), because an 8-exercise, 4-set routine is 32 of them,
  written while the start holds the person's lock and a connection. Saved one at a time, with 16 people starting
  together on a database slowed to lower's speed, a typical start took 5.5 s. Together, 2.3 s (2026-12-26).
- **What the routine held on the day (V185 to V187, `routine_run_plans`).** Approved by Nate, 2026-12-26, for programs
  of several weeks: "did 5 of 6" can't be asked of a routine that has been edited since. When the server opens a
  run, `RoutineRunPlans` compares the routine with the person's latest plan for it and either points the run at
  that one (`routine_runs.plan_id`) or saves a new one. The table grows with edits, not with workouts.
  - A step holds its id, position, exercise, the exercise the person does there instead, how many times it
    plays (rounds, or 1 in a warm-up or cool-down) and a countdown's seconds. Not the name, start, end or group
    (`routine_runs`) and not the targets (V181), which change far more often: the two are read together by step id.
    The exercise a V181 target was for is `chosen_exercise_id`, else `exercise_id`.
  - Compared by content, not by `routines.version`: that moves for a rename and doesn't for a person's choice.
  - One per person even on a family routine, so removing somebody takes theirs and nobody else's.
  - Not unique, on purpose: a unique index could refuse the set that opened the run. A duplicate only costs rows.
  - ⚠️ As with the targets, an offline workout gets the routine as the server has it when it syncs.
  - Null means unknown (before V187, or the routine was gone by then). Never fill it from today's routine.
  - A swap for today is not in it: the set says what was done, at that step.
  - Done steps are the plan's step ids that have a set in the run. A set at a step the plan doesn't have was
    added to the routine during that workout: extra, never a missing one.
- **Two writers, one person each.** Create/update write the request rows' targets as `personId`'s
  own, by position; `PUT .../routines/{id}/targets` writes only that person's, for someone who may
  not change the routine. Neither ever touches another person's row. A step id that isn't the
  routine's is skipped, not refused (a stale page).
- **Each person orders their own list, family routines included (V140).** A routine's place has
  ONE home per list: `routines.sort_order` in its own person's list, a `routine_list_positions` row
  (person, routine) in anyone else's. Never put a second copy of either anywhere else.
  **`RoutineListOrder` is the only class that reads or writes a position**, like `RoutineTargets` for
  targets; `RoutineService` keeps the guards and the DTOs and calls both.
  - **Becoming Family writes a row on top of every other person's list** (`RoutineListOrder#placeForHousehold`, from
    create and from update turning it on); **turning Family off deletes the routine's rows**; the
    routine's delete cascades; `PersonService.remove` deletes the person's rows (`person_id` is a soft
    reference, for V139's reason). A person with no row (added to the household after it was shared)
    sees it on top, newest first, until they arrange their list.
  - **`RoutineListOrder#topOf` is the head of the WHOLE list** (own routines and placed rows), or a new
    routine would land below a family routine someone moved up.
  - **Reorder takes the whole list, family routines included, and refuses anything else** (400).
    Every build sends the whole list it shows, so a build from before family routines still matches.
  - `FamilyRoutineTest`'s "one list, each person's own order" block pins all of it (verified red with
    the positions ignored and with the person cleanup removed). `family-routines.spec.ts` proves it in
    a browser.
- **Copy names "(copy)" when the target's list already shows the source** (their own routine, or a
  family routine they can see), and carries the target person's own targets where they had set
  some, else the source person's view of them.
- **The app offers Family and Your targets only where `FAMILY_ROUTINES` is on** (`utils/earlyAccess.js`).
  Since 2.0 that is every household: `/me`'s `earlyAccess` lists released features too, so the
  gates stay in the code and follow the server's flag.
- **Target fields show only on a TIMED routine** (Nate, Dec 6: hidden on routines that aren't
  timed, exposed on timed ones). `routineDraft.js#showsTargets` is the one predicate (the routine's
  or the draft's type, `timedSteps.js#isTimedRoutine`), used by the builder and the Routines list's
  Set targets. Only the FIELDS are hidden: every target still loads,
  rides along on save, and `PUT .../targets` and the Log screen's Target line are unchanged. A
  family routine somebody else manages therefore offers no way into the builder on a plain routine
  (its card lists the steps; Start, Copy to... and the report remain).

## Alternatives and each person's own exercise (V182 to V184)

Approved by Nate, 2026-12-26, for 2.5: one routine with alternatives in it, not a second "mod" routine that has to
be kept in step by hand. Three things, each with one owner:

- **The list is the routine's** (`routine_step_alternatives`, V182): exercises in order, each with a short note
  ("No bar needed"). It is content, so it is in `contentOf`, goes with copies and links, and a creator's change to
  it is offered to copies like any other. Whoever does the alternative sees its note in place of the step's, which
  describes another exercise; one without a note keeps the step's (`noteFor`). Null in a save is a build that doesn't know them, and keeps them.
- **The choice is the person's** (`routine_step_choices`, V183), used every time until they change it; no row is the
  step's own exercise. `PUT /api/people/{id}/routines/{id}/steps/{id}/choice` is its only way in and `RoutineChoices` its only
  writer. It may be ANY exercise they can use, not only a listed one. Taking an alternative off the routine leaves whoever does it
  doing it. A choice never travels: not in a copy, a link or a client's routine, and it never marks a copy as edited.
  `person_id` is a soft reference, so `PersonService.remove` deletes them.
- **The target is per person AND exercise** (`routine_step_targets.exercise_id`, V184; null is the step's own, so
  nothing already stored changed). With none for the exercise somebody does, the sets and reps planned for the step's
  own carry over and the weight never does: 12 knee push-ups is a fair start, a barbell's weight on dumbbells is not.
  Reps never carry between a hold and an exercise counted in reps.

**Older apps** read the fields they always had, which stay the step's own exercise and target, and play the routine
as written. What a person chose is in new fields beside them (`alternatives`, `chosen`, `alternativeTargets`), and
`utils/stepAlternatives.js` is the one place that lays the choice over the step.

**A private client's exercise** counts as theirs to use when it is an alternative in a routine they have
(`ExerciseRepository#findUsableByMember`), or their set would be refused and lost.

**Swap is for today.** In a self-paced routine it is `routineSwaps` in the app's state, by step position; in the timed player
`run.swaps`, for the rounds still to come. Neither is a request. "Keep for next time" (the Log page and the review,
not the player, where the clock is running) also queues the choice, through the ordinary outbox, so it works with
no signal. It is queued in the same tap: the page may be gone a moment later.

Not built: a swap in the step's record of the day (`routine_run_targets` still holds the step's own
target), alternatives over the AI connector, one choice for a whole multi-week program.

Pinned by `parity-step-alternatives.spec.ts` (every mode), `family-step-alternatives.spec.ts`,
`stepAlternatives.test.js` and `stepChoice.test.js`.

### Replacing an exercise (Nate, 2026-12-28)

"Replace" on an exercise's sheet in the builder puts another one in its place. Before it, changing a move was Remove, Add
exercises, find it and drag it up from the end, and its time, note and targets were gone. The step's place, circuit, time,
rest, note and alternatives stay. The person's targets follow the rule for an alternative (`targetInstead`): sets and
reps carry, the weight never, and only the sets between a hold and reps. It is saved as a NEW step (no id), so in a
family routine other people's targets and choices for the old exercise go with the old step. Swap is for one day; an
alternative is a choice for each person; Replace changes the routine.

## Runs done together (phase 2b, V141)

Full narrative: `docs/architecture/data-model.md`, "Who's doing this?".

- **Each person has their OWN run; a group key ties them.** Never one shared `routine_runs` row:
  `person_id` cascades from `people` and `workout_sets.routine_run_id` is NO ACTION, so removing one
  person would break everyone else's sets. The device mints `groupKey` once at Start
  (`AppStateContext#startRoutineTogether`), and each person's run key separately.
- **`groupKey` is lenient like the rest of `routineRun`** (`cleanKey`): blank or too long is
  dropped, never a 4xx. It is stored once, at the run's open (`updatable = false`).
- **Who took part = runs with that group key THAT HAVE A SET**, read inside the account
  (`tallyByRoutine`'s join, `findTogetherWith`). Ticked but logged nothing is not taking part; a
  forged or colliding key in another household names nobody. `FamilyRoutineRunTest` pins both
  (each account check verified red).
- **Keep `findTogetherWith` to its three joins; the service filters its rows to the runs shown.** As one
  nested query (own sets, window and account all in SQL) it read only ~30 pages but cost ~200 ms of CPU
  to PLAN, four times any other query in the flow. That is paid whenever the plan isn't cached and is
  seconds on a Basic database under load, where the report was seen loading for over 15 s (2026-12-23;
  the link to this query is likely, not proven there). Now ~23 ms.
- **`RoutineDto.lastTogether` is the latest done run's group, as person ids** (just the person for a
  run started alone; empty if never done, and empty where members can't see each other). The app
  ticks it, filtered to who this login can still log for.
- **The sheet reads the routine from the LIVE list and follows `lastTogether` until a box is touched**
  (`useRoutineStart`'s `askingNow`, `WhoIsDoingThisSheet`'s `chosenByHand`). Opened straight after a
  reload it starts from the list restored off the device, which can predate the last run's other sets;
  the `refreshAfterRestore` answer then brings the whole group. Capturing either at the tap ticked only
  the starter (nightly, Dec 18; `family-routines.spec.ts` with a 750ms API delay, 1 in 3 red).
- **The report's `others` ("Who has it" on the routine's page) is who else has the routine and when each last did it** (Duet, 2026-12-25:
  a trainer's report said "Not done yet." about a routine the client had done, because a client does
  their own COPY). `Routine.sourceRoutineId` now records what Copy to was made from (set only when
  the copy is for somebody else); copies from before that are recognized by who made them, the name
  and the date (`findCopiesHeldByOthers`). A family routine is on everybody's tab, so everybody is
  listed. Empty without VIEW_OTHER_PEOPLE, so a private client learns nothing about the others. "1 of
  3 exercises" counts steps with a set in the latest run, and is left out when Free's window hides
  that run.
- **The report's `people` is the person first, then the others by name; only the person where
  members can't see each other** (`RoutineRunService#who`). "Nth time" stays per person.
- **History is unchanged on purpose**: naming the others there would put another person's data
  into History's fingerprint.
- **The question shows only when all hold:** the routine is Family, the household has
  `FAMILY_ROUTINES`, members see each other, and this login can write two or more people
  (`useRoutineStart#asksWho`). Every other start is the one-person start it always was.

## Timed routines (phase 3, V142-V143)

Full narrative: `docs/architecture/data-model.md`, "Timed routines". Plan: the Claude Doc "Huddle:
timed and cardio steps in routines", Phase 3.

- **`routines.routine_type` is a TYPE (`standard` | `timed`), not a flag** like `is_family`:
  Family is a property any routine can have, Timed is what kind of routine it is (the player and
  its review are its own code). Default `standard`, so no existing row changed.
- **A step's SHARED settings live on the step** (`routine_exercises`: `step_mode`
  `countdown`/`until_done`, `duration_seconds`, `rest_after_seconds`, `note`); each person's weight
  and reps stay in `routine_step_targets`. `StepSettings` normalizes on the way in (blank note, 0
  rest, unknown mode -> null), and a time is kept on an Until done step so switching back loses
  nothing. One row is one set: there is no sets count, and doing an exercise twice is two steps
  (the builder's Duplicate, a copy with no step id).
- **Turning Timed ON needs `EarlyAccessFeature.TIMED_ROUTINES` (409 otherwise; RELEASED to every household in Huddle 2.0 (`released = true`, free on every plan; Nate, Dec 13); the switch stays as a kill switch)**;
  turning it off never does, and a timed routine stays timed (and openable) if the household
  loses it. Unlike Family it needs no shared visibility.
- **`RoutineRequest.routineType` null means an older build**: the server keeps the routine's type
  AND every kept step's settings (`RoutineService#writeStepSettings` returns at once). Never let a
  request that sent no type write settings, or an older build saving a timed routine wipes every
  step's time. A build that sends the type sends every step's settings, by position, and they
  replace what was there. `TimedRoutineTest`'s OlderBuilds block (verified red).
- **Timed off keeps the settings, hidden.** The draft and the request carry them either way, so
  turning Timed back on loses nothing. Copy keeps the type and every step's settings.
- **The defaults are applied by the app, at the moment a step is in a timed routine**
  (`timedSteps.js#withStepDefaults`: cardio 5:00 Countdown, any other Time exercise 0:30 Countdown,
  a rep exercise Until done; no rest, no note). A step with any mode keeps it. Cardio is the
  library's names (`LIBRARY_CARDIO`, checked against the picture files) plus a household exercise
  with the Cardio muscle: there is no cardio field.
- **No rest after the last step**: not offered, not counted, not shown on the Log screen
  (`timedSteps.js#restAfter`). A last step's stored rest is kept, hidden, in case it moves up.
- **A Countdown with no time is marked "No time set" in the warning colour (plain words, never a pill: it read as a button)**, and starting the routine warns once
  (`useRoutineStart`, "Start anyway") and runs those steps as Until done. Nothing is saved.
- **`timedSteps.js` is the one place these rules live** (the total, the summary, the Target line),
  so the builder, the Routines list, the start and the Log screen can never disagree.
- **The step note is a FOURTH note concept**, so it is always labelled "Step note", never just
  "Note" (`coaching.md`'s note table): one step of one routine, written by whoever manages it,
  shown to everyone doing that step. In both kinds of routine since 2026-12-28 (Nate): the player's pill, or a
  box of its own above the numbers on Log (`ExerciseDetail`, `stepNote`).

## Timed routines: the review and save (phase 5, V144-V146, V148)

The player logs nothing; its review turns each person's step results into sets
(`utils/timedReview.js`, `components/timed/TimedReview.jsx`). Plan doc: "Huddle: timed and cardio
steps in routines", Phase 5. Narrative: `docs/architecture/data-model.md`.

- **A review's set goes into the RUN's workout, never "the live one"**
  (`WorkoutSessionService#sessionForRoutineSet`; Nate, Dec 7: "a routine that was completed days in
  the past shouldn't be saved to the current day's workout"). The review can sit on the device for
  days. Order: the run's own workout (`routine_runs.workout_session_id`, V144) if the set falls
  within AUTOCLOSE of it (an ended one is stretched to the set); else the live workout, unless the set
  is from BEFORE it began; else a new workout at the set's time, already ended if a live one exists or
  it is stale. Same person lock as `getOrCreateLiveSession`. A set with no run never comes here.
  `TimedRoutineSaveTest` pins each branch. **Never "simplify" it back to the live workout.**
  A set that carries the run's key but lands OUTSIDE the run's workout (past AUTOCLOSE of it: a hand
  set logged the next morning while the review still waits) is kept outside the run and names
  nothing (`RoutineRunService#attach`; Duet run, Dec 8: it renamed that morning's workout).
- **The client must never promote that answer to the live workout.** `LOG_SET`'s and
  `START_WORKOUT`'s `onSettled` write `liveSession` only for a session with `endedAt == null` that
  `isSessionEnded` doesn't name (`reviewSave.test.js`, red without either guard). Done then ends the
  workout only of somebody whose open workout holds the run (`useRunReview.js#runInLiveWorkout`).
- **Starting a timed routine starts the workout** (`POST /people/{id}/sessions/live/start`, the
  durable `START_WORKOUT` write from `TimedPlayContext#start`): it opens or joins the live workout and
  ties the run to it. An already open workout is joined, never replaced.
- **Three set columns (V145), each with one meaning:**
  | Column | Means | Records / volume |
  |---|---|---|
  | `elapsed_seconds` | how long a REP step took in the player | counts as active time (Trends' Time, the grid); never a hold's time |
  | `clock_timed` | a Countdown chose when the hold stopped | ranks like any hold (Nate, Dec 8: the review's Time field lets it be lowered, so one left alone was held for all of it) |
  | `weight_not_recorded` | the weight is unknown, stored as 0 | ranks for nothing and adds no volume (`ranksOnValue` / `ranksOnWeight`); still a set and a workout |
  | `reps_not_recorded` (V148) | the reps are unknown, stored as 0 (never a failed set) | the same as `weight_not_recorded`; left out of the set's text, never drawn as 0 ("35 lb · 0:40", `formatSet.js`, Duet loop 5 N1) |
  `SetMeasures` and `formulas.js` mirror each other, pinned by `shared/record-rules/set-measures-cases.json`;
  V146 (and V148 for `reps_not_recorded`) covers the columns in the set indexes the stats loads use. **Deviation from the plan:** the
  plan stored a rep step's time in `duration_seconds`; that column means "a hold" everywhere
  (`isHold`, ranking, the Time stepper), so it got its own column. CSV export and import carry
  all four as the file's last columns, imported through `recordTimedStep` (`import-export.md`).
- **Discard ends the workout the routine opened (`freshWorkout`) while nothing is in it**
  (`lib/endWorkout.js#liveWorkoutHasSets`: queued, in History, or seeded on the Log), through the
  same `endWorkoutNow` the end sheet uses. Anything it can't rule out counts as a set.
- **The player and review hide the status banners** (`AppShell`, the play route): the page is sized
  to exactly one screen, and banners above it pushed the controls below the fold.
- **Weight and reps come ONLY from each person's OWN target** in the routine, else 0 weight for a
  bodyweight or timed exercise, else not recorded. **Never their last set** (Nate, Dec 11, after
  TestFlight: filling numbers in from History "is more hurtful than helpful"; `lastSetOn` was
  removed). Never another person's
  target, and never the plan's reps: `playSteps.js` keeps those apart (`target.plan`), so the player shows
  them and the review asks (Duet run, Dec 8: Max was saved Nate's 10 reps and earned a PR for them).
- **An unknown number is MARKED, never required (the review hand-off, Nate, Dec 11).** Save always
  saves: a round left with no weight saves weight 0 + `weightNotRecorded`, with no reps reps 0 +
  `repsNotRecorded` (`timedReview.js#rowSet`). Never a plain 0 for an unknown (a failed set, or
  bodyweight), and never a gate: a missing weight is asked for once ("Add weights"), then Done saves.
- **Reps alone are not a gap (Nate, 2026-12-29).** A family's 30-second circuit has no rep targets, so its review was 24
  empty boxes, a count by every name, and "12 lines were saved without all their numbers" on the end card, though the
  timer had saved every round's time. Such a line now shows those times ("35 lb · 0:30, 0:30") with a quiet "Log reps"
  (`lineTakesReps`), and no count, sentence or status mentions it. A weight nobody knows keeps its empty box and "Add", and
  so does a round turned on by hand, which has no time either.
- **Each review write is keyed `review-<runKey>-<step>`** (idempotency key and tempId), so a second
  Save, a replay or a reload never doubles a set. A set logged on the Log page during the run marks its
  step saved (`markStepSaved`, `run.results[i][pid].set`), and the review shows it as Saved and skips
  it. `clientLoggedAt` is the step's own end time, so rest and History order stay honest.
- **One review waits at a time, on the device, and is never saved without the person.** It lives in
  the persisted run (`timedRunV1`, status `review`, edits in `run.review`); `persistedCompatibility`
  pins a review-state run from before edits existed.

## Rounds and sections (the builder hand-off, V147)

Full narrative: `docs/architecture/data-model.md`, "Rounds and sections". Design: the artifact
"Huddle routine builder hand-off" (Duet, Dec 2026).

- **`routines.rounds` (1-10, default 1), `round_rest_seconds` (null or 0-3599) and
  `round_rest_until_ready` (BIT) are the Workout's repeats and the rest between them;
  `routine_exercises.section` (`warmup` | `main` | `cooldown`, default `main`) is where a step
  plays.** A warm-up and cool-down play once; the Workout plays `rounds` times; the round rest runs
  after each round but the last. Nothing rests between sections, and the last step of a section
  has no rest (`timedSteps.js#restAfter` takes the next step).
- **Every reader takes steps in section order**: the server stores them that way
  (`RoutineRequest#inSectionOrder`, a stable sort) and the draft sorts on load
  (`routineDraft.js#inSectionOrder`), so an older build that reordered across a heading cannot
  interleave them for long.
- **Null means "leave it" for an older build**: rounds, the rest and the until-ready flag are each
  written only when sent, and sections only when some row sends one (`sendsSections`). Going back
  to 1 round keeps the rest, hidden; the stored value is never cleared by the stepper.
- **Starting to use rounds or sections needs `TIMED_ROUTINES` (409; released in 2.0)**; a routine that
  already has them keeps them without it, and a request that leaves them as they were is never
  refused (`RoutineService#writeRoundsAndSections`: the check runs only when the routine did not
  use them before). Copy carries all of it. `RoutineRoundsSectionsTest` pins each case.
- **The total is one rule** (`timedSteps.js#routineTotal`): Warm-up + rounds x (Workout steps +
  their rests) + (rounds - 1) x round rest + Cool-down; an untimed step counts every time it plays
  (Nate, Dec 13); until ready adds no time and says "rests until ready". The builder's bar and the Routines list use it.
- **Rounds show only on a Timed routine** (Nate, Dec 13). A standard routine keeps the ones it has,
  hidden, and turning Timed off hides them again without clearing them. **Its warm-up and cool-down show on
  both** (Nate, 2026-12-28; hidden with the rounds before that): headings in the builder and on the routine's
  page, while Log goes through the exercises in the same order as ever.
  The ways in are the same for both: the choice at the top of Add exercises, and More options (Nate chose
  this over an "Add" row for each on the page).
- **The Family switch's absence is explained**: where members can't see each other
  (`membersSeeEveryone === false`), the builder says "Family routines need {Member} privacy set to
  Shared" instead of the switch silently missing.
- **The builder's boxes show the plan's sets and reps** where a person has none, with a line saying they are the
  plan's. A weight typed beside them leaves them so; typing over the reps makes the whole target theirs.
- **The player expands rounds into one step per round** (`playSteps.js`, the player hand-off), so
  each round is its own row in the review, its own set and its own idempotency key.
- **`api/routines.js` names every field it sends** (`routineBody`): a new request field must be
  added there too, or it never leaves the device (the rounds were dropped there at first;
  `api/routines.test.js`).
- **Builder UI** (the hand-off, adjusted with Nate on Dec 9): the settings (name with no label,
  Family, Timed, Rounds in matching boxes) sit on the page under a hairline, with no card; compact
  rows (grip, picture, name, summary, chevron), one container per section under a bare heading
  (no "Plays once"), the repeating Workout in an accent box headed "Circuit" and "N rounds" (exercises on their own are plain rows, `timedSteps.js#isLoose`) and the round
  rest at its foot; the step editor is a bottom sheet holding Remove (with an Undo toast,
  `showToast`'s `action`); the add screen picks Warm-up / Workout / Cool-down and always opens on
  Workout; a step crosses a heading by drag or one grip arrow press (`moveRowByOne`), and with headings
  shown an arrow at a section's edge goes into the NEXT section even when it is empty (it has no
  heading on screen, so a step moved out could never come back; Duet, Dec 13). The review's headings
  are bare too (no "Plays once", Dec 13).
  The page is one 560px column, like the player and its review (Duet, Dec 11), and "Use for all
  steps" says what it did on a line under it in the sheet ("Rest 0:30 set on 4 steps."), never a
  toast: Modal paints over toasts, so one played out unseen under the sheet.
- **The builder bar keeps room above it for the Undo toast** (`.routine-builder-bar`'s
  `margin-top`): the toast floats just above the sticky bar, and without the room it sat on "Add
  exercises", the last thing on the page (Duet, Dec 13). Change the toast's height or offset, or the
  bar's, and re-check at 375px.
- **Known: the step sheet jitters when the keyboard opens in Safari.** A centred Modal jittered
  too (tried Dec 9), so it is not only the sheet chasing `--visible-viewport-*`; not yet
  diagnosed on a device. Nate kept the sheet for its width.


## Following a family routine on your own phone (phase 6, V149-V151)

Full narrative: `docs/architecture/follow-along.md`.

- **The starter's phone owns the clock; the server only RELAYS it.** `routine_groups` holds one
  published snapshot per group (`state`, the run as the starter's phone sees it, in server time,
  `utils/groupRun.js#snapshotOf`) with a `version` that only moves forward
  (`RoutineGroupService#publish` ignores an older one). Never move timing onto the server: the
  run is wall-clock on every phone, and a joined phone that loses the connection keeps playing from
  its own copy.
- **The step log lives in the snapshot, not in a table.** Each step's result travels with the run
  (`stepLogOf`), so a joined phone rebuilds its person's results from it. A separate step-log table
  would be a second record of the same facts.
- **Each person still has their OWN run and their own sets, exactly as in phase 2b.** A joined
  phone starts its person's run under the key the starter's phone minted for them (the snapshot's
  person) and the same `groupKey`, so taking part, "Nth time" and the report are unchanged.
- **The hand-off ends nobody's routine.** When a person follows on their own phone, the starter's
  phone marks them `away` and calls `handOffRoutineRun(personId, runKey)`: their routine fields
  clear on this device and the key goes on `PERSON_DEFAULTS.handedOffRuns`, which the one
  `END_ROUTINE_RUN` watcher skips. Clearing the fields any other way would queue an END for a run
  that is still going on the other phone. `AppStateContext.routineRun.test.jsx` pins it (red without
  the skip).
- **Invitations are sent once per person per group** (`routine_group_members.invited_at`), push
  when the login has a working address (`push_devices`), else email (`RoutineInviteDelivery`).
  Only a run started on a phase-6 build invites (`run.group.invited === false` at Start): a family
  run restored from an older build is published but invites nobody.
- **Every read and write is account-scoped and person-checked** like every routine endpoint: a
  group is found by (account, key), and checking in requires a person this login may log for.
- **"Finished on their own" is a column beside `left`, never a fourth follow state**
  (`routine_group_members.finished_at`, V151). A check-in of `left` with `finished: true` stamps it
  once; any later check-in that is not `left` (rejoining) clears it with `left_at`. A new state value
  would read as `following` on a server or starter phone one build older (unknown states map to
  FOLLOWING), so a finished person would show as in step; the additive field degrades to a plain
  "Left". `RoutineGroupTest` pins both halves.

## Tags on routines and the workout type (V203, V204)

Nate, Dec 27, 2026: "make sure it is obvious to the user what type of workout it is - full body, upper, upper
push, HIIT, that type of thing". Exercises had already gone from one "type" to several tags of a household's
own, so routines use those same tags rather than a second idea.

- **`routine_tags` (V203) links a routine to rows of `tags`**, the household's one list, with exercise tags' limits
  (50 a routine, 100 characters) and rename, delete and quota rules. It cascades from both sides, so deleting
  a tag, a routine, a person or a household takes the links with it.
- **The nine workout types are ordinary tags with reserved names** (`RoutineTags.WORKOUT_TYPES`,
  `workoutType.js#WORKOUT_TYPES`). Nothing else marks them, so an exercise tag already called "Core" is that type.
- **The suggestion is never stored.** `workoutType.js#suggestedType` works it out on the device from the steps'
  primary muscles, their measure and the timing, so it follows every edit and works offline. It says
  nothing when it can't tell. `routines.suggested_tag_off` (V204) is the one thing kept: somebody took
  it off. Tested against 43 real workouts it agreed with 33; HIIT, cardio and mobility are its weak ones.
- **Order on screen**: workout types first (the suggestion leading unless it is off), then the household's own
  by name. A card shows the first, one more and "+2"; the page shows them all (`TypeLine.jsx`).
- **Null `tags` or `suggestedTagOff` in a request leaves them** (`family`'s rule): apps from before 2.5 save
  routines without either. `[]` clears them.
- **What leaves the household is only the nine types.** `SharedRoutineDto` filters them, so a link, Explore and a
  copy added from one never carry a household's own words. Copy to keeps
  every tag, except to or from somebody who can't see the others' training (a trainer's private client): types only.
- **Tags are not content** (`contentOf`): changing one doesn't move `version`, so no copy is told of an update.
- For a member, a tag on another person's routine is in use, so they can't rename or delete it; a family
  routine's always counts. A private client sees a tag only by its own exercises and routines
  (`TagRepository.findVisibleToMember`).
- A household at its tag limit still gets a routine added from a link, without the tags it has no room for
  (`getOrCreateIfRoom`). In the builder a new tag over the limit is refused like any other.
- Routine saves are online-only, so tags never sit in the outbox. The builder's draft holds them in every mode
  (`parity-routine-tags.spec.ts`).

Pinned by `RoutineTagsTest`, `workoutType.test.js`, `routine-tags.spec.ts`.

## Sharing by link and Explore (Duet loop 2, V153-V156)

Plan: the "Loop 2" section of Duet's Claude Doc (B86xf6ABJsbj69rEHeaLwh). Notes:
`docs/duet-loop/feat-routines-sharing-explore.md`.

- **A link is `routines.share_code`: 10 random base62 characters** (`ShareCodes`, `SecureRandom`),
  unique by a filtered index, NULL when not shared. Sharing an already-shared routine returns the
  same link; Stop sharing clears it, so sharing again makes a NEW link and the old one stays dead.
  The URL comes from the server (`emailProperties.appUrl`'s origin + `/r/<code>`): inside the app the
  page's own origin is `capacitor://localhost`.
- **Who may share is `RoutineService#mayShare`, sent as `RoutineDto.canShare`**: any routine on the
  login's own person (`isSelf`) that the login may change, except one a trainer assigned
  (`assignedByUserId == null`; Q6). A copy from a link, Explore or Copy to may be shared, and reads
  "Shared by" its sharer (Nate, Dec 20: round 2's "only routines you made" was dropped as too fiddly;
  Copy to stamps the copier as maker, as it always did). `shareCode` goes out only to someone who may
  share. Enforced on the server (403); the app hides Share.
- **Step notes go out with the link** (Nate, Dec 20): they are the routine's cues. The share sheet
  previews exactly what the link shows, read from the public endpoint itself, so a note is seen
  before it is sent.
- **A link is live only while all hold** (`RoutineLinks`): the code exists, the
  routine exists (deleting it deletes the code with the row), and the sharer's login can use Huddle
  (owner, or an ACTIVE membership: a paused member's links are off). Everything else is a 404 that
  says "This link isn't active", never a 403 that tells a stranger something exists.
  That page still leads somewhere (Nate, 2026-12-26): signed out, what Huddle is, Start free and Sign in, which
  don't come back to a dead link; signed in, "Go to your routines".
- **Add makes the person's own copy and never a second one.** Your own routine, or a copy you already
  have (`findFirstByPerson_IdAndSourceRoutineIdOrderByIdAsc`), is answered with that routine and
  `alreadyHad: true` (Duet, B; Copy to... still makes another). The copy keeps the original name, the
  type, rounds and rest, goes on top of the list, and is marked `source_routine_id` / `source_name`
  ("Nate S.", or the creator's name) / `source_version`, plus each step's `source_step_id`, so
  an update can be compared ("Updates to a copy", below). None of those are foreign keys: the original may be
  deleted and the copy stays.
- **Each step's exercise: a library exercise is used as it is; anything else goes through
  `ExerciseService.add`**, which finds the adder's own exercise of that name and measure (case-
  insensitive, scoped like the catalogue) or creates it, and checks the quota after dedup. Never a
  second matching rule here.
- **`routines.version` moves only when the routine's CONTENT changes** (`RoutineService#contentOf`
  compared before and after `update`: name, type, rounds, rest, and each step's exercise, section and
  settings). A reorder, a target or a favourite does not. A copy's `edited_since_copy` is set the
  same way.
- **Updates to a copy** (Dec 23, 2026; `RoutineUpdateService`, no migration: V153 and V154 had the
  columns). A copy is behind when its live source's `version` is past both `source_version` and
  `update_dismissed_version` (`Routine#isBehind`). `RoutineDto.updateAvailable` says so, on the list only
  and only to someone who may change the copy; the liveness rule is read just for copies that are
  behind, so an ordinary list costs no more.
  - **No snapshot of the copied version is stored**, so the change list is the copy NOW against the
    source NOW (`RoutineChanges`). On an untouched copy that is what the creator changed; on an edited
    one it is what updating would do, and the sheet warns first.
  - **Steps match by `source_step_id`**, then by exercise name and measure for a step the person took
    out and put back. A kept step keeps its row, so targets and logged sets stay with it. New steps go
    through Add's own exercise matching.
  - **The name is the creator's only while the copy is unedited.** Which edits were made isn't
    recorded, so on an edited copy the name is taken to be the person's, and stays.
  - **Update and Keep mine send the version that was shown.** A source that moved since answers 409
    (`ROUTINE_CHANGED_AGAIN`) and the sheet reads the list again.
  - Update waits while this device is playing the routine. A different device playing it is not
    known; its run keeps its own steps, and sets logged at a removed step stay in History.
- **Link previews** (Dec 23, 2026). Messaging apps read raw HTML, so the web app's own Static Web App
  runs one small function on `/r/*` (`frontend/share-preview/README.md`) that serves `index.html` with
  the routine's tags. The picture is `GET /api/shared/{code}/preview.jpg` (`SharedRoutineImage`: the
  Huddle mark with up to four drawings in its circles, cream inside and outlined in the logo's colours, and the length beside it; Nate, Dec 24, 2026). The
  circles are `huddleMarkGeometry.js`'s, whole and unaltered, and one without a drawing stays plain. The cream one always holds a drawing when
  there is any (one exercise goes there), because empty it looks like something is missing. The
  runtime image has no fonts, so the digits and few words are outlines (`share/card-outlines.tsv`,
  `CardText`), and the numbers come in the picture's address from the function. Any failure is the plain page. The
  route is added by `enable.mjs` in the deploy workflow, never committed to the config. The App Store
  app opens these links itself and never meets the function.
  The WebP reader is named in code, not found by `ImageIO.read`: from the packaged jar ImageIO never
  finds it, so lower's first pictures fell back to the Huddle logo while every local check passed.
  iMessage shows only a card's title, site and picture; the description line is for other apps.
- **Routines, Programs and Explore are three views of the Routines tab** (Nate, 2026-12-30), the first two built the
  same way: what it is, search, sort, a + that makes that kind, cards. The one somebody picks is kept for each person
  in `sessionStorage` (`lib/routinesView.js`), so a refresh, Back from a card and coming back to the tab find it. Not a
  saved preference: opened another day, it lands on Programs while one is under way, otherwise on Routines, and on
  Explore for somebody with nothing of their own.
- **Explore is the Huddle login's own routines that the admin switched on** (`routine_gallery`,
  `creators`). The login is one setting per environment, on the creators row (`creators.login_user_id`,
  set on the admin Explore page): no default, unset means Explore is hidden. A routine shows only
  while it was created by that login and its link is live; switching it on turns its link on. The
  gallery is cached for a minute (`ExploreService`).
- **The public read is rate-limited** (`SharedRoutineRateLimiter`: 60 opens per IP per 10 minutes,
  10,000 an hour overall, IP from `ClientIpResolver`), and Add 30 per login per hour. Both answer 429.
  The per-IP number is `app.rate-limit.shared-routine-views-per-ip-per10-min`, raised in the local
  profile (every phone on a home network is one address there).

## Cover photos (V232-V234, Dec 28, 2026)

A creator's photo across the top of a routine's or program's Explore card and page. Plan:
https://claude.ai/artifact/Dr8TR9o4TLCf5SkWdmcm78.

- **Who:** only a login a `creators` row names (`Covers#mayAdd`, sent as `canAddCover`), on its own routines and
  programs. Today that is Huddle's. Outside creators wait for the terms, Report and the upload confirmation. The
  editor is on the web only (`coverMenu.js` says why); everyone sees the photos, on the web and in the app.
- **Framed once, room for more.** Nate, Dec 28: "go with your recommendation on the cover photos, and for you to
  build it in a way that would make it easy to change to multiple different framings if we needed that flexibility in the
  future". So the uploaded photo is never cropped, `creator_photo_framings` holds a row per photo and place, and every
  place reads its own or `ALL`. To give a place its own framing: name it (`<CoverPicture place="…">`), and let the
  editor save it. No migration, no new upload. Every place is 16:9 now, so the editor's card is exactly what shows.
- **What Huddle's own seven covers taught** (Dec 28, added by hand in a browser, as Nate will): a photo that already
  has the cover's shape can't be dragged until it's zoomed, so the hint says to zoom first; Save sits in the sheet's
  foot, because a laptop's window is shorter than the sheet; and nothing moves while saving.
- **What is stored:** `CoverImages` opens the JPEG (at most 3000 px a side, one at a time: production has half a CPU)
  and writes two files of its own, 2000 and 600 wide, with nothing of the original but its pixels, so no location or
  camera details. `AzurePhotoStore` puts them in the environment's storage account (`app.photos`, made by
  `worktrac-deploy`'s `infra/backend.bicep`); locally they are in `backend/target/photos`. No storage set up means
  `canAddCover` is false and no cover is sent.
- **A photo row never changes.** A new photo or framing is a new row with files of its own, because a copy points at
  the row it was given. `UnusedPhotos` deletes, daily, what nothing has pointed at for a day.
- **Copies** hold the photo in a gallery row of their own with `shown = 0`, which Explore never reads. Add and "Update
  my copy" set it; "Keep mine" leaves it; the creator deleting, stopping or removing takes it from nobody. Only the
  creator's own routine gives its photo out by link: a copy shared on shows drawings.
- **On the Routines and Programs tabs** (Nate, Dec 30: "just like explore", then "A small cover ... make sure there is
  delineation between that photo and the exercise pictures"): `CardPictures.jsx` puts it before the drawings at their
  height, with a line between, so Start stays where it was. The list already carries it, so there is no other request.
  Huddle's mark stands beside "From Huddle" (`TypeLine.jsx`), where a creator's own picture would go; `SharedByName`
  lets nobody else be called that. The Log page's routine cards are the same card, so they show both too.
- **All of a photo or none of it** (`CoverPicture.jsx`; Nate, Dec 29: "one of the images won't load fully"). On one bar
  of signal a download can stop partway without an error, and the browser leaves the strip it has. With the service
  worker in front, a refresh was handed the same stuck download, so it stayed cut off (reproduced in Chromium with a
  photo server that freezes). So a photo is invisible until its `load`, and one that is slow or fails is asked for once
  more as `?again`: another address can't be joined to the stuck one. The first is kept, so a slow photo never starts
  over. The worker's cache ignores what follows the `?`.
- **Older apps** ignore the new fields. When only the photo changed, they open an update that lists nothing and can
  still take it.
