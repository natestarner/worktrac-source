# Data Model Notes

- The app must keep each person's workout data (exercises, sets, reps, history) fully
  separate — every workout-related table should scope rows to a specific person, and
  every query must filter by the active person.
- **`workout_sets.rest_seconds`** (added in `V17__add_rest_seconds_to_workout_sets.sql`)
  records how long a person rested before a given set, for the Trends "rest between
  sets" feature. The full rule lives in `WorkoutSetService.java`
  (`logLiveSet`/`logSetIntoSession`/`computeRestSeconds`) and `WorkoutSet.java`, but the
  invariants any future change must preserve are:
  - **Null unless the set was logged through the live-session endpoint**
    (`POST /api/people/{personId}/live-sets` → `WorkoutSetService.logLiveSet`). Anything
    logged through `POST /api/sessions/{sessionId}/sets` (`logSetIntoSession`) always gets
    `null` — **do not** gate this on the session's `manual` flag instead. `manual` only
    catches sessions created via the retroactive "Log a past workout" flow; it misses an
    old, originally-*live* (`manual = false`) session being resumed via History's "Edit"
    button to append a forgotten set days later, which is exactly as untrustworthy for
    rest-time purposes. Gating on which endpoint handled the write catches both cases,
    because `logSetIntoSession` is *only* ever called when the frontend is in that
    explicit "editing a specific existing session" mode (see
    `frontend/src/components/log/ExerciseDetail.jsx`'s `handleLogSet`), never for
    real-time logging.
  - Null for the first set of an exercise in a session (nothing to diff against).
  - Otherwise, computed once at insert time as the gap between this set's effective logged
    time and the most recent prior set's `created_at` for the *same session + same exercise*
    — scoped by exercise, not just session, so supersetting into a different exercise between
    sets doesn't corrupt the number.
  - **"Effective logged time" is the client's `clientLoggedAt` when the request supplies it,
    otherwise the server `Clock`.** A live-set write now carries the moment it actually
    happened, and `created_at` honors it — so a set logged now but synced later (retry after a
    dropped response, or a future offline replay) keeps an honest `created_at` and therefore an
    honest rest gap, instead of measuring the sync moment. When `clientLoggedAt` is absent
    (older/other callers) it falls back to the `Clock`, so the invariant below and
    `RestSecondsTest` are unaffected.
  - **Immutable after insert**, by construction: `WorkoutSet.restSeconds` has no setter.
    Editing a set's weight/reps (`editSet`) must never touch it, and deleting or editing
    a neighboring set does not retroactively recompute it — it's a snapshot of what
    actually happened at the time, not a live-derived value.
  - Computed from the app's injected `Clock` bean (`ClockConfig`), not `Instant.now()`,
    so it's deterministically testable with `MutableClock` (see `RestSecondsTest.java`),
    matching the same pattern `WorkoutSessionService` uses for its 8-hour staleness rule.
- **Log-set idempotency (`workout_sets.client_key`, added in `V40`/`V41`).** The log-set
  request carries an optional client-generated `idempotencyKey`; `WorkoutSetService.findDuplicate`
  returns the already-committed set (with `isPR = false`) instead of inserting a second row, so a
  retried or offline-replayed write can't double-log. A unique filtered index backstops the
  concurrent case. Blank/absent key ⇒ no dedup. This is what makes the frontend's optimistic
  log-set + retry safe. **Correcting a set's weight/reps must never be expressed as a re-dispatch
  of its create under the same `idempotencyKey`** — `findDuplicate` returns the already-committed
  row regardless of the new payload, so a same-key edit-via-recreate is silently discarded if the
  original create already landed. See the "editing a still-queued offline set" Resolved Incident
  below: an edit is always a genuinely separate `EDIT_SET` write, never a mutation of the create.
- **Rest-timer display preference (`people.rest_timer_enabled`, added in `V39`).** A per-person
  setting, but persisted account-side (not per-device localStorage) and surfaced on each person in
  `/api/auth/me`, so Settings shows every person's toggle at once and it syncs across devices. Set
  via `PUT /api/people/{personId}/rest-timer-preference`. Display-only: `rest_seconds` is recorded
  regardless. A one-time client migration (`lib/restTimerMigration.js`) carries any legacy
  localStorage value up on first load.
- **Exercise notes** are two independent, coexisting features — don't conflate them:
  - **Persistent note** (`person_exercise.note`, added in
    `V35__add_note_to_person_exercise.sql`) — a standing per-person reminder shown every
    session for that exercise (e.g. "keep elbows tucked"). Set via
    `PersonExerciseService.setNote` / `PUT /api/people/{personId}/exercises/{exerciseId}/note`.
    Isolated per person the same way `is_favorite` already is. A note (like favoriting, tagging,
    and adding a custom setup field) also puts the exercise in the person's Log picker
    (`PersonExerciseService.listForPerson` — picker = favorited UNION noted UNION tagged UNION
    has-a-custom-field UNION logged; see the 2026-08-05 Resolved Incident below for why *all
    four* of these have to be in that union, not just favorite/note/logged) even if it was
    never favorited or logged: without this, the frontend's `personExercises.find()` would miss
    it and fall back to the personalization-less catalog DTO, making the just-saved
    personalization invisible on screen.
  - **Session note** (`session_exercise_notes` table, added in
    `V36__create_session_exercise_notes.sql`) — scoped to one workout, keyed on
    `(session_id, exercise_id)`. Managed by `SessionExerciseNoteService`
    (`com.worktrac.backend.sessionexercisenote`). Two write paths mirror the
    `logLiveSet`/`logSetIntoSession` split above: `PUT
    /api/people/{personId}/live-exercise-notes` calls
    `WorkoutSessionService.getOrCreateLiveSession` first, so a note can be saved *before
    any set is logged* in a workout; `PUT
    /api/sessions/{sessionId}/exercises/{exerciseId}/note` targets an explicit (typically
    past) session directly. The previous session's note is surfaced back via
    `StatsService.getLastSession`'s `LastSessionDto.note` (the "Last time" card) and via
    `WorkoutSessionService`'s History DTOs (`HistoryEntryDto.note`).
  - **Both types: a blank/whitespace-only save deletes the underlying row** rather than
    storing an empty string, so "has a note" can be tested by row presence alone — don't
    special-case empty strings anywhere downstream.

## Muscles worked (V90–V93)

What an exercise trains, so the app can show it (a body diagram and a line of muscle names on the
Log screen) and, later, count it (a muscle heat map on Trends). Planned 2026-11-06 together with
in-app how-to videos, which share the same entry point and the same library-curation problem.

- **`muscles`** is reference data: a fixed list of codes (`chest`, `rear_delts`, `cardio`, …) with
  a display name, a sort order and two flags — `drawn` (has a shape on the body diagram) and
  `counted` (counts toward muscle statistics). Every muscle is drawn: sixteen with the body art
  library's own outlines, and neck, hip flexors, abductors and adductors with outlines of ours
  (`bodyOutlines.js`, since V109; `.claude/rules/body-art.md` says how to add one). Only
  `full_body` and `cardio` are not: they are labels for conditioning work, neither drawn nor
  counted.
- **`exercises.counts_toward_muscles`** (V127, 2026-12-04) says whether an exercise's sets count
  toward its muscles at all. It is 0 for stretches and cardio: a hamstring stretch keeps
  hamstrings as its muscle, for search, filters and its drawing, but stretching is not hamstring
  work, so its sets count as conditioning, like Full body and Cardio. A column rather than
  another label because the muscles stay true either way; changing it later is a data change
  with no code.
- **`exercise_muscles`** holds `(exercise_id, muscle_code, role)` with role `primary` or
  `secondary`, one row per pair. Library and household exercises use the same table.
- **One list, three copies, one test each.** `shared/muscles/muscles.json` is the agreed list; the
  database must equal it (`LibraryExerciseMusclesTest`) and so must the client's
  `utils/muscles.js` (`muscles.test.js`). The server only ever sends codes; names come from the
  client, which drops a code it does not know (an App Store build lives for months).
- **Every library exercise has a primary muscle**, enforced by `LibraryExerciseMusclesTest`. V93
  matches by name, so a typo would otherwise insert nothing and fail silently. A library exercise
  added later is described in the same change.
- **On the catalog row only** (`ExerciseDto.primaryMuscles` / `secondaryMuscles`, in sort order),
  not on `PersonExerciseDto`: muscles are a fact about the movement, not personalization, so the
  client looks an exercise up in the catalog by id. Resolved in one query per list call
  (`ExerciseMuscleResolver`), keyed on the account like the catalog itself.
- **Absent means empty.** A catalog cached before these fields existed, and an exercise created
  offline (a temp row), have neither field; `exerciseMuscles()` returns empty lists for both.
- Not a return of the categories V33 dropped — see `trends.md`, "Deliberately not built".

### A household's own exercises

- **Picked when the exercise is created** — optional `primaryMuscles` / `secondaryMuscles` on
  `POST /api/exercises`. That is a durable offline write, so `ExerciseMuscleWriter` refuses nothing:
  unknown codes are dropped, a code listed both ways stays primary, absent means none. Written only
  on the branch that genuinely inserts; a replay or a duplicate name leaves the existing row's
  muscles alone (`CustomExerciseMusclesTest`).
- **The temp row carries them** (`AddEditExerciseModal`), so the strip shows them before the create
  syncs, and the queued `CREATE_EXERCISE` variables carry them so the server stores them on replay.
  Both are sent only when something is picked, so a create without muscles is the request it always
  was. `parity-custom-exercise-muscles.spec.ts` checks the screen in every mode and the server
  afterwards (verified red by dropping them from the queued create).
- **The picker prefills a suggestion** (`utils/muscles.js#suggestMuscles`): the library exercise
  closest to the typed name (`utils/exerciseMatch.js`). Movement words decide ("Cable Fly" is a fly),
  and equipment only breaks ties. The same answer supplies the suggested picture. A guess the person can change, never saved on its own.
- **The picker is grouped by body area** (`components/exercise/MusclePicker.jsx`, 2026-11-08). The
  22 muscles as one flat wall of chips read as noise, and most exercises use 2-4 of them. Five
  rows (`utils/muscles.js#MUSCLE_GROUPS`, client-only: the server has no groups) start closed and
  each names what is picked in it, so a suggestion or a saved set reads without opening anything.
  A tap still cycles primary -> secondary -> cleared. `muscles.test.js` fails if a muscle is in no
  group or two, since an ungrouped muscle could never be picked. The chips wear the body diagram's
  colour: primary is solid `--color-muscle`, secondary is that colour at `--muscle-helping-opacity`, the
  same token the About sheet's key reads, so a muscle tapped here looks the same in the About sheet
  afterwards (it was the one place muscles still showed in the orange accent).
- **On Add exercise the picker starts folded to one row** (`AddEditExerciseModal`'s
  `MusclesField`, 2026-11-26): "Muscles worked" over a summary in the About sheet's words
  (`muscleText.js#pickedSummary`: "Chest · helped by Triceps"), "Not set (optional)", or the
  suggestion with "Suggested from <exercise>". Tapping it opens the picker inside the same card,
  under a hairline, so it reads as that row's contents (a first cut opened it below the card and it
  read as the rest of the form); the chips and their taps are unchanged. A divider separates it from
  "Measured in" above. The row's accessible name is just "Muscles worked" and the summary is
  its description. The picker's key is folded into its hint line (a swatch beside "primary" and
  "secondary"), in Customize too.
- **The app says "primary" and "secondary"** (2026-11-08), matching the data model's own
  `primaryMuscles` / `secondaryMuscles`. It said "main" and "helping" at first, and so did the CSV
  columns (now `Primary Muscles` / `Secondary Muscles`); they were renamed outright, with no
  fallback for the old names, because nobody had used them yet. The picker's hint is one fixed line
  ("Tap once ● primary · twice ● secondary", the swatches being the colour key), not a running
  commentary on the last tap: the chips' colours already show that. It must fit one line inside
  Add exercise's card at 375pt (251px there); the longer "Tap once for primary, twice for
  secondary." missed by 2px and wrapped (2026-11-26).
- **Changed later through `PUT /api/exercises/{id}/muscles`**, an online-only write from Customize.
  Same "who may" as rename (the creator or the owner; `EDIT_OWN_SHARED_RESOURCE` + the service
  check, pinned in `MemberPermissionsTest` and verified red), but without rename's "nobody else is
  using it" 409: muscles describe the movement and relabel nobody's history. Library exercises 403.
- **Not in the CSV.** Export carries no muscles column, so importing a file into a fresh household
  brings custom exercises back without muscles (library exercises get theirs from the name).
  Adding a `Muscles` column is possible later; the round trip stays byte-identical meanwhile
  because neither side writes one.

## How-to videos (V94)

A library exercise can carry one how-to video (`exercise_videos`): a pointer to a public YouTube
video, played inside the app. Built 2026-11-06; the first 57 videos (Muscle & Strength's own
YouTube clips) arrived the same day in `V97`, from `docs/exercise-videos/library-videos-2026-11-06.csv`.
That README records how they were found and checked, and why the other 106 have none (most of
Muscle & Strength's newer clips are on Vimeo, locked to their own site). Nothing about the design
depends on which channel a video comes from.

- **Rows arrive by migration**, like the library itself. `scripts/video-migration.mjs` turns a
  reviewed CSV (`exercise,video_id,start_seconds,source_label`) into a migration that matches
  library exercises by exact name and **throws if any name matched nothing**. V93's name matching
  failed silently on a typo; this one fails every backend test instead. Proven against a local
  database with a deliberately misspelt row (2026-11-06).
- **An id, never a URL.** `ExerciseVideoDto` is `{ provider, videoId, startSeconds, sourceLabel, tall, shared }`,
  the table checks `LEN(video_id) = 11`, and the client builds the only two URLs it ever uses: its
  own `/embed/youtube.html` page and a plain YouTube watch link. The embed page validates the id
  again, so nothing in a row can point the player anywhere but YouTube.
- **A household's own exercises too, since 2026-12-28.** "Library only" (2026-11-06) ended with creators, whose
  exercises are their own. A link is pasted, never a row by migration: `data-model-reference.md`, "A household's own
  how-to videos".
- **Only `active` rows are sent.** `ExerciseVideoChecker` asks YouTube's oEmbed endpoint about each
  video once a day (04:30 UTC, ShedLock'd to one replica): 200 means embeddable, 400 means no such
  video (measured: a well-formed id that does not exist answers 400, not 404), and 401/403/404
  mean private, embedding turned off, or removed (YouTube's documented behaviour, not reproduced
  here). Anything else, including no answer, changes nothing, so a YouTube outage cannot hide every
  video. A video that comes back is shown again. Rows are never deleted.
- **On the device:** the catalog is cached like the names, so the play button and the sheet are the
  same offline. The player itself needs YouTube, so offline it is replaced by a sentence (the one
  connectivity branch, on `resilience.md`'s register). Nothing loads until the play button is tapped,
  and the video starts muted. In the App Store app the embed page comes from the web host, because
  YouTube refuses to play inside `capacitor://localhost` (`native-apps.md`).
- **Ads:** monetised channels can show YouTube's ads inside an embed, and we cannot turn them off.
  Accepted for now (2026-11-06); our own videos are the long-term answer.

## The 2026-11-06 library expansion (V98-V101)

Fifty exercises joined the library (163 to 213), approved by Nate from a hand-curated shortlist.

- **Where they came from.** The free-exercise-db dataset (Unlicense; names and muscle facts only)
  had 526 strength exercises with gym equipment that the library lacked. These were matched by name
  against Muscle & Strength's exercise directory, and kept only where the movement matched closely.
  Duplicates of exercises we already had under another name were dropped ("Dumbbell Flyes" is our
  Dumbbell Chest Fly), along with false matches and obscure variants. 50 remained.
- **Huddle's naming.** Equipment first, as V34 set out, and "Single-Arm" rather than "One-Arm".
  The other names lifters type ("Crush Press", "SLDL", "Tricep Kickback") are aliases (V100).
- **Each arrives complete.** Muscles (V99) are described the way V93 described the exercise's
  closest relative. Videos (V101) cover the 22 whose Muscle & Strength clip is on YouTube; the other
  28 are on site-locked Vimeo and have none (`docs/exercise-videos/README.md`).
  `LibraryExerciseMusclesTest` (213) and `LibraryExerciseAliasesTest` (69) pin the counts, and
  V99-V101 each throw on a name that matches nothing.
- **A household that already made one of these keeps its own.** Their row holds their History.
  The picker's search shows their row instead of both (`utils/exerciseSearch.js`), the same "own
  account first" preference that creating an exercise applies. Nothing on the server changes, and
  the library row stays reachable wherever it is already in someone's list.

## The 2026-12-04 time exercises (V127-V131)

144 exercises joined the library (316 to 460) so routines can hold timed and cardio steps: 12
cardio, 61 holds and carries, 64 stretches and yoga poses, 4 warm-ups, two plyo push-ups and
Scissor Kick. Picked with Nate from RepDB's free drawings; the reviewed list is
`repdb-timed-exercises.csv` beside the thumbnails. Bench and band versions of stretches with a
plain one, balance-dome and TRX moves, rehab and neck drills, resting poses, Planche and Human
Flag were left out, and five near-twins of existing exercises became their other names.

- **Names** follow V98/V115 (equipment first, "Single-Arm", Push-up spelling) and use the plain
  word for cardio ("Run", "Bike Ride"), with RepDB's and common names as aliases (V130).
- **Measure and load.** Every hold, carry, stretch and cardio is a Time exercise; Inchworm, the
  plyo push-ups, the band warm-ups and Battle Rope Double Slam count reps. Only the 11 that hold
  or carry a barbell, kettlebell, dumbbell, sandbag or landmine are `external`; the rest are
  bodyweight, so the box reads Added (a vest on a run is fine).
- **Muscles** are RepDB's primaries in Huddle's vocabulary, no helpers. Stretches and cardio do
  not count toward them (`counts_toward_muscles`, above).
- **"Longest hold" became "Longest time"**, and "timed hold" became "Time exercise" in the help,
  since a run is not a hold. The records themselves are unchanged.
- **No videos yet**; they are their own change.

## The 2026-12-23 gym exercises (V159-V163) and the common version first

34 exercises joined the library (460 to 494): machines, cables, and barbell and dumbbell staples.
They are batch 1 of three, approved by Nate; `docs/exercise-library-expansion.md` has the lists and
what is left. Naming, load type, muscles and other names follow V115-V117.

- **Machine Calf Extension** was asked for by a user. You sit with your legs out and press a foot
  plate, so it is not Seated Calf Raise (knees bent under a pad): its weights are not comparable and
  the picture would be wrong. RepDB has no drawing of it, so one was pieced together from Leg Extension.
- **Search lists the common version first.** A larger library means more variations of each lift, and
  they would bury the one most people want. So a name that is exactly what was typed leads, then an
  exercise whose whole OTHER name is ("squat" is another name of Barbell Back Squat), and ties within
  a tier go to the name with fewer words ("Leg Press" before "Horizontal Leg Press"). It needs no
  popularity data and is the same for everybody. To change which exercise leads for a plain word, move
  that word's alias.

## The 2026-12-23 home exercises (V164-V168)

Batch 2: 49 exercises (494 to 543) for bands, bodyweight, exercise ball, rings, kettlebell, Pilates and
yoga flows, by the same rules. The three Downward Dog flows are Time exercises that count toward no
muscle, like Downward Dog to Low Lunge; the Pilates moves count reps. Jackknife Sit-up is V-Up, so it
is another name of that.

## The 2026-12-23 rest of RepDB (V169-V173)

Batch 3: 173 exercises (543 to 716), everything RepDB draws that the library lacked, less the
duplicates and one bad drawing listed in `docs/exercise-library-expansion.md`. By the same rules:

- **TRX, band and balance dome work is `bodyweight`**: the weight box reads Added.
- **28 count toward no muscle**: the stretches, the easy balance holds and the resting yoga poses.
  Strength holds (Planche, Human Flag, the planks, the isometric neck holds) do count.
- **"BOSU" and "Suspension" are other names**, so either brand or plain word finds the exercise.
- Both web picture caches went from 600 entries to 900, above the library's new size.

## The 2026-12-27 review (V190-V194)

Batch 4: 34 exercises (716 to 750) from a review of the whole library Nate asked for, plus 200 or so other
names and small corrections:

- **Versions that shared one exercise are split** where lifters track them apart: Seated Dumbbell Overhead
  Press (Nate's example), Seated Overhead Dumbbell Tricep Extension, Seated Smith Machine Shoulder Press,
  Wide-Grip Pull-up, Leg Press Calf Raise, Incline Treadmill Walk. **Sets already logged stay where they
  were**: nothing says which version an old set was. Their other names moved with them.
- **Swim, Hike and Sprint take a distance** (`distance_style`, V177): Swim per 500 m, the others as pace. They have no how-to video on purpose.
- **High Knees and Butt Kicks stop counting toward muscles**, like Jump Rope.
- **Tibialis Raise says calves**, as the kettlebell one does: there is no shin muscle to name.
- Sixteen drawings and four corrected ones were pieced together by code from Huddle's own.
- Waiting for RepDB to release their drawings: Figure 4 Stretch, and the quad, hamstring, glute and IT band
  foam rolls. (Marching in Place came with V210, drawn by code.)

## The 2026-12-27 everyday names (V202)

97 more other names for 51 exercises, after Nate asked about names like "lawnmower pulls". They come from trying the
exercise names in 621 YouTube workouts in the app's search. Names that mean different things to different people
(Commandos, Toe Touches, Around the World, Knee Hugs) were left out on purpose.

"Alternating", "left", "tempo" and the like are not other names: search leaves them out when what was typed finds
nothing (`data-model-reference.md`).

## The 2026-12-27 home workout moves (V210-V214)

Batch 5: 36 exercises (750 to 786), the moves Nourish Move Love and other workout creators use most that the
library lacked:

- **Footwork is timed cardio that counts toward no muscle**, like High Knees: Lateral Shuffle, Fast Feet,
  Heisman, Line Hops, Step Jack, Marching in Place, Standing Punches. Jumps done for reps (Squat Jack, Pop
  Squat, Pogo Jump, Single-Leg Hop) count, like Squat Jump.
- **Step Jack and Lying Hip Raise are named apart from near neighbors**: "Side Step" alone reads as a step-up
  or the banded walk, and "Hip Raise" is another name of Glute Bridge.
- V202's "Step-Out Jack" moved from Jumping Jack to Step Jack. "Low-Impact Jack" went: search finds Step Jack without it.
- Left out: Inner Thigh Lift (already there), High Row (it is Wide Dumbbell Row), and B-Stance Squat and
  Reverse-Grip Chest Press, whose drawings didn't show what makes them different (the stance, the palms).
- Every move was checked against a written guide, its own video and a blind reading of the drawing. Other names
  that mean a different move were left off ("Side Step", "Running in Place", "Suitcase March").
- All 36 drawings were pieced together by code from Huddle's own.

## The 2026-11-30 library expansion and video backfill (V115-V120)

103 exercises joined the library (213 to 316), reviewed with Nate. After this every library
exercise has a drawing and a how-to video.

- **Where they came from.** Claude Duet listed every exercise that both RepDB's free dataset (a
  drawing) and YouTube (an embeddable how-to video) had and the library lacked: 119 candidates. 13
  were dropped. Most duplicated an exercise we already had: Wide-Grip Pull-up is Pull-up (the same
  video), Weighted Pull-up and Weighted Dips are Pull-up and Chest Dip with added weight (both are
  bodyweight load type, so a second name would split their records), Seated Dumbbell Shoulder Press
  is Dumbbell Overhead Press, and so on. The rest had no usable video. Their names became aliases of
  the exercise they duplicate. The three mobility stretches were left out by Nate's choice.
- **Huddle's naming** as V98 set out. The RepDB and Muscle & Strength names are aliases only where
  search would not already find the exercise from them. Search matches every typed word inside the
  name, so "Close Grip Push Up" already finds "Close-Grip Push-up".
- **"Sissy Squat"** moved from being an alias of Weighted Sissy Squat to the bodyweight exercise's
  own name (V117 deletes the alias before adding the others).
- **Tracking and load type are on the row** (V115): all reps except Plate Pinch (a timed hold),
  load type by V108's rule, and the band exercises are bodyweight (a band has no number to enter).
- **Muscles** (V116) started from Muscle & Strength's exercise profiles, trimmed to V93's rule
  (real helpers only).
- **Videos.** V119 holds the new exercises' videos and V120 the 134 older ones that had none.
  `docs/exercise-videos/README.md` has the sources and how start times were set.
- **Test names.** Tests that create a household exercise use names the library will never have
  ("Zorp Squat", "Zorp Dip"). "Zercher Squat", "Sissy Squat" and "Ring Dip" are library exercises
  now, so creating one resolves to the library row.

## Exercise thumbnails (V110/V111)

Every library exercise has a drawn thumbnail, shown beside it in exercise search (the Log tab's
search screen and the routine builder's). Added 2026-11-29. Since 2026-12-16 it also shows on the
Log page's chips, beside the name on the exercise screen, and at the top of the About sheet and
every preview; each looks the key up on the cached catalog row by id, because the person's own
exercise list carries none.

**Where the pictures come from.** They are made outside this repo, in the sibling folder
`huddle-exercise-thumbnails` (its README has the whole pipeline). 428 are RepDB's free flat
drawings (github.com/RepDB/exercise-dataset), restyled by code only: transparent background,
charcoal shirt, terracotta shorts. 32 were drawn with Grok on a green screen for exercises RepDB
lacks or matches poorly, then keyed and framed by the same code. RepDB's free-tier licence asks for
a visible "Exercise data by RepDB (repdb.co)" link (the last line of Help, outside the collapsed notices), allows in-app use
only, and forbids using its images as input or reference for a generative model.

**How one reaches the app.**

1. `finalize.py` writes `final/168/<key>.webp`: 168px, 3x the 56px tile, WebP quality 80 with
   lossy alpha 80. About 5.5 KB each and 1.2 MB for the library, against 3 MB for the 192px set at
   quality 90 / lossless alpha, with no visible difference at the size drawn (they always sit on a
   solid cream tile, so the alpha edge is never seen against anything else).
2. Those files are copied into `frontend/public/exercise-images/`, so they ship in the bundle: the
   App Store app has every one on the device. The web app's service worker keeps each picture the
   first time it is shown (`CacheFirst`, 30 days), the usual way for content images, and offline a
   picture never shown on that device draws the placeholder. They were precached at first; that
   took the install from 36 files to 249 and from ~0.3s to ~1.5s to become active locally, and since
   an install is all-or-nothing, one picture failing on a weak signal held up the whole app's
   offline cold boot. `offline-durability.spec.ts` caught it (2026-11-29).
3. `exercise_images` maps a library exercise to its key, seeded by name (V111 throws on a name
   that matches nothing). `ExerciseDto.imageKey` carries it, resolved once per list call.

**Why a key in the database rather than deriving the file from the name.** Library rows have been
renamed by migration before (V16, V34). A key survives a rename, and an installed App Store build
keeps finding the file it shipped with. Why a table rather than a column: see the rule
(`workout-data-model.md`), it is History's fingerprint.

**The row.** A 56px tile on the drawings' cream ground (`--exercise-art-ground`, a dimmer cream in
dark mode, never a dark one, since the drawings need a light ground), the name, and one muted line: why it matched when the
name is not the reason, otherwise its main muscles (at most three), plus "Timed" for an exercise
held for time. A household's own exercise shows the picture chosen for it, or the app's dumbbell when
nobody chose one (an initial nobody asked for would read as a person, since the person switcher draws
people that way; Initials is one of the choices), and its line starts with
who made it, "Created by you" / "Created by Sam", the Configure sheet's wording. The tile itself
carries no word like "custom": the same dumbbell is what a library exercise shows when its picture
can't load, so only the line can say which it is.

**A second, larger set for the player (Duet loop 4).** The timed player draws the exercise up to
340px tall, where the 168px file is visibly soft. `frontend/public/exercise-images-512/` holds the
same 460 keys at 512px, re-encoded from `huddle-exercise-thumbnails/final/512/` at the list set's
quality (WebP q80, lossy alpha 80; ~20 KB each, ~10 MB in all) by
`scripts/encode-exercise-images-512.py`, which only reads that folder. Only the player asks for
them (`exerciseImageSources(key, { large: true })`, `ExerciseThumb large`), and it falls back to
the 168px file, then the dumbbell, through the same `onError` chain. On the web they are cached as
seen under their own `CacheFirst` entry (`exercise-images-512`, 900 entries), never precached, for
the reason above; the App Store app ships them all. Lists keep the 168px set. A redrawn picture
needs both files; nothing checks the 512 set against the keys, because a missing one only falls
back to the smaller drawing.

## Search aliases (V95/V96)

Lifters type "OHP", "RDL" and "military press"; the library says "Barbell Overhead Press" and
"Romanian Deadlift". `exercise_aliases` holds the other names of 47 library exercises, sent on
`ExerciseDto.aliases`, and the picker's search (`utils/exerciseSearch.js`) matches them after the
name. It also matches the muscles an exercise mainly works, after aliases, so "hamstrings" lists
what trains them. A result found either way says so under its name ("Also called OHP", "Works
Hamstrings"), because nothing in the name is highlighted.

- **Search only, never identity.** The duplicate-name check on create stays on the name, so an alias
  can never silently turn somebody's "Military Press" into the library row. History, PRs, the CSV
  round trip and the History filter never see an alias.
- **Curated, not imported.** Only names people actually type: abbreviations, the name without its
  equipment, and well-known synonyms. Loose synonyms that name a different movement are left out (a
  stiff-leg deadlift is not a Romanian deadlift). An alias that is another library exercise's name,
  or one shared by two exercises, fails `LibraryExerciseAliasesTest`.
- **The library expansion will need more of these.** Each new library exercise should arrive with
  its common other names in the same migration.

## Endurance (time-based) exercises

Added V46–V50. The problem: the app could only record a set as **weight × reps**, so time-based
work was faked by encoding the unit in the exercise *name* — the seeded library literally shipped
`Plank (sec)` and `Side Plank (sec)`, where the person typed seconds into the `reps` field.
Nothing downstream knew those numbers were seconds, so a 60-second plank was stored, ranked,
exported and charted as "60 reps at 0 lb".

### The product shape

**An exercise is measured either in reps or in time, and the screen tells you which.** That is the
entire idea a person has to learn. The log screen keeps its two steppers, its one primary button
and its set list; only the second stepper's meaning changes.

The library therefore carries **one entry per movement with its natural measure** — Plank, Wall
Sit, Dead Hang and Jump Rope are time; Burpee, Mountain Climber and Air Squat are reps. There are
no `(Time)` suffixes and no duplicate rows: two entries whose difference the picker cannot explain
is friction at exactly the wrong moment. Movements that genuinely go both ways are served by
"+ Add your own exercise" (one tap from the picker's search box), which grew a Reps/Time toggle.

Two rules decided every seeded row: **things you count are reps; things you sustain are time**, and
**a hold is a different movement, not a mode** (`Glute Bridge` / `Glute Bridge Hold` is a
legitimate pair; `Plank` / `Plank (Time)` would not be).

### Why `reps = 0` rather than a nullable column

The first design made `reps` nullable with an XOR constraint. That is more self-describing and it
was not worth it: `int` → `Integer` across 31 backend and 38 frontend call sites, NPE risk at every
`weight × reps`, seven DTOs changed, and a migration to rewrite every existing plank row.

V50 retires the hack itself: `Plank (sec)` and `Side Plank (sec)` become `Plank` and `Side Plank`,
typed as duration, with each logged set's `reps` moved into `duration_seconds`. Nothing is
reinterpreted — those numbers were always seconds. Leaving them would have put two Planks in the
picker with no visible explanation of the difference, which is the exact friction the
one-entry-per-movement library exists to avoid.

`reps = 0` on a hold is **not a sentinel standing in for "unknown"** — a hold genuinely has zero
repetitions. That makes every weight-based aggregate fall out correctly for free: volume is
`weight × 0 = 0`, `totalReps` adds 0, and the row still counts as a set. It also made the legacy
conversion trivial, since `Plank (sec)`'s stored numbers already *were* the seconds.

The cost is that `reps == 0` cannot be the "this is a hold" marker — it is also a legal strength
value (a failed set). The marker is the exercise's `tracking_type` server-side and
`durationSeconds != null` client-side, and that distinction is load-bearing.

### The hold timer

Manual entry alone would have been the wrong shape: mid-plank you cannot type, and you cannot watch
a clock while looking at the floor, so the honest answer to "how long can you hold it?" would have
been "go get your watch" — in an app whose stated purpose is being usable *during* a workout. Two
ways to fill the field, matching how people actually plank: hold to the prefilled target and tap
**Log set** (one tap, identical to logging a bench set), or **Start timer** → **Stop** → **Log
set**. Stopping deliberately does not log.

It reuses `UIContext`'s existing per-person ticker rather than adding a second mechanism, and both
timers were converted to **wall-clock** (`endsAt` / `startedAt`) at the same time — see
`.claude/rules/log-screen.md` for why counting interval fires is wrong on a device whose screen
locks.

### The deliberate limitation

A hold is ranked on **seconds alone**; added load does not enter the comparison, so a 60s bodyweight
plank ties a 60s 45-lb plank. A load-adjusted hold would need the person's bodyweight, which the app
does not store, and inventing a formula produces a number larger than anything they actually did —
the same trap `.claude/rules/trends.md` documents for est. 1RM. **"Heaviest load held" is a second
record instead**, exactly as `heaviestWeight` sits beside `bestEst1rm` rather than being fused into
it. Bodyweight tracking, if it is ever added, is what would retire this.

### What was deliberately not reserved for

Distance and pace (running, rowing, calories) is the one remaining modality, and it is **not**
reserved for here. This codebase already ran that experiment: V6 shipped `tracking_type` with
`CHECK IN ('strength','cardio')`, its comment stating the reservation existed so the addition
"won't require a schema rework later". It sat unused for **45 migrations**, and when the feature
became real `'cardio'` turned out to be the wrong shape — V46 rewrote the constraint and V47 added
a column regardless. The reservation saved nothing it was meant to save.

What matters instead is that the extension path stays additive, and it does: distance later is one
CHECK-widening migration plus nullable columns plus a third arm on the same `isDuration` branch.

RPE, tempo and per-side disambiguation are out of scope for a different reason — they are
*annotations on a set*, not measures, so they never interact with `tracking_type` at all.

### An adjacent gap found while building this (its own change)

- **Bodyweight tracking** would retire the hold-ranking limitation above and make bodyweight-lift
  progression honest generally.


## Routine runs (phase 1d, V133-V136)

Phase 1d of the timed and family routines plan: each time someone does a routine is a **run**, and
the workout and each set point back to it. That gives History its routine line ("Push Day · 52
min"), each routine a page of its own on Trends (`trends.md`), and the end of a routine its "Push Day complete" screen.

**Why the device names the run.** Starting a routine has always worked offline, because it is
pure client state. A run created by a server call would have made it an online-only write, or
needed a second queued create and a temp-id mapping for every set behind it. Instead
`startRoutine` mints a key (`PERSON_DEFAULTS.routineRun`), every live set carries the run on its
own durable variables, and the server opens the `routine_runs` row the first time it sees the key.
Whichever set lands first opens it, in any order, after any outage. Ending a run is one more
ordinary queued write, sent by a single watcher in `AppStateProvider` when the person's run key
goes away, so every way a routine ends (Finish, End routine, End workout, starting another one)
ends the run without each path having to remember.

**Why a run counts only once it has a set.** A routine started and abandoned before a set was
logged leaves no row at all (the server never saw its key), and one opened by a set is "done".
`timesDone` and the report read the same rule (`findDoneRuns`), so the two never disagree. (The report's
screen became the routine's page on Trends on 2026-12-26, read off History, where a run with no set isn't either.
The endpoint stays for installed apps, and for `others`.)

**Why Free clamps the report's runs but not the count.** The Free-tier window (`billing.md`) is
applied to what the report SHOWS: its recent runs, their lengths and average, and each step's
points, which are the workouts themselves, the same 90 days History shows (keyed on the run's
start, as History keys on the workout's). Times done and last done stay the whole history, on the
report and on the Routines list. The routine's end sheet's "Nth time" is counted from that list, and a
clamped count would tell somebody their 20th run was their first: the same false claim as a PR
against the visible window, which is why PR detection reads full history on Free. A clamped count
would also read "Not done yet" for a routine last done four months ago, the "looks complete"
failure. A routine whose runs are all before the window says that, going by the list's count. `RoutineRunFreeWindowTest` pins both halves and the
downgrade-then-upgrade round trip.

**Why steps needed stable ids first.** The routine edit used to clear its steps and rebuild them,
so every save gave every step a new id. Sets logged at a step, and the report's "each step over
time", hang off that id, so `RoutineService#keepSteps` now keeps each step's row: matched by the
id the builder sends back, or (for an older build that sends none) by exercise, in order.

**Why the routine's name is on the workout.** A name that can change after the fact (a run
ending empty takes it away) has to be somewhere History's fingerprint covers, and the session row is. `workout_sessions.routine_name` is stamped by the
first run's first set (the session row's `row_version` moves, so the fingerprint already covers
it), and it survives the routine being renamed or deleted, which is what History should show.

**Not carried by CSV export/import yet.** The round trip stays byte-identical because no column
was added; a "Routine" column is a follow-up.

## Family routines and everyone's own targets (phase 2a, V137-V139)

Phase 2a of the timed and family routines plan: a **Family** switch shares a routine with the
household, and every person keeps their own weight and reps for each step ("Your targets"). Rules:
`.claude/rules/workout-data-model.md`, "Family routines".

**Shared like a household's own exercises.** A family routine is one row, stamped with who made it
(`routines.created_by_user_id`), and changed under the custom-exercise rule: its creator, the owner
and Trusted logins, plus anyone who may write the routine's own person. Everyone else sees it on
their list, marked with a Family tag, and opens it locked. What is personal — runs, sets,
targets — stays with its person, so nothing new is exempt from the person rule. The row belongs to the account's
primary person whoever made it (V175, `FamilyRoutines`), because that is the one person Huddle never
removes: made in a son's list and owned by him, it was deleted for everyone with him. Where members can't
see each other (a Pro practice on Private), nothing is shared: a family routine is not on a
client's list and the switch is refused.

**One home for targets.** `routine_step_targets` (step, person, weight, reps, unit) holds every
person's targets on every routine, the creator's and trainer programs' included. V139 copied the
old per-step targets in as the routine's own person's, so
assigning a program, the builder and the Log screen's Target line all read one place. The DTO sends
each person their own target; on a family routine somebody hasn't set targets on, it sends the
plan's reps (its maker's, kept on the step) and never a weight, because a parent's weight is the wrong number for a
child. The whole plan, sets and ranges too, is beside them (`plan`, V226). An older build reads the same three fields it always did, so it already shows each person
their own.

**A different target each round (V176; Nate, Dec 25).** "95×12, 115×10, 135×8": rounds 2 and up are rows
in `routine_step_target_sets` under the person's target, which is still round 1's, so an older app shows
round 1's numbers for every round. The switch, the wording and how an older app's save is read are in
`data-model-reference.md`, "A different target each round".

**Two writers.** Saving the routine writes the saver's own targets (by position); someone who may
not change the routine saves theirs through `PUT /routines/{id}/targets`. Neither touches anybody
else's row. Removing a person deletes their targets (the column is a soft reference: the step
already cascades, and a second cascade path from `people` is one SQL Server refuses).

**Each person's own order (V140).** There is no Family group: a family routine sits in the one
list wherever each person put it (Nate, Dec 6). Its position in its OWN person's list stays on the
routine (`routines.sort_order`); everyone else's is a row in `routine_list_positions` (person,
routine, position), so a routine's place in a list has exactly one home. Making a routine Family
writes a row for every other person at the top of their list, like a routine they had just made;
turning Family off deletes the routine's rows (shared again, it lands on top again) and gives it to the
person whose list it was turned off from; deleting the
routine cascades; removing a person deletes theirs (`person_id` is a soft reference, for V139's
reason). A person added to the household after a routine was shared has no row for it, so it sits at
the top of their list, newest first, until they arrange it. A new routine goes above everything,
the family routines a person has placed included (`RoutineListOrder#topOf` takes the lower of the two
heads). Reorder takes the whole list, family routines included, and writes each position to its
home; every build sends the whole list it shows, so builds from before family routines still match.
The list costs one extra query only when it holds somebody else's family routine.

**Early access (released in Huddle 2.0).** Family routines shipped switched off; 2.0 set
`released = true` for every household, free on every plan (Nate, Dec 13), and the gates below stay
as a kill switch. Before that: `accounts.early_access` (V137) holds the
unreleased features switched on for one household from the admin portal (production included);
`/me` tells the app, and the server refuses Family for a household without it. Releasing the
feature is flipping `EarlyAccessFeature.FAMILY_ROUTINES`'s `released` flag. The builder's target
fields are behind the same switch, and shown only on a timed routine (Nate, Dec 6:
`routineDraft.js#showsTargets`, which Phase 3 now answers from the routine's type).

**What 2a does not do.** "Who's doing this?" and one run for everyone (2b), timed routines (Phase 3)
and any AI connector change. The connector already lists family routines, read-only, because it
reads the same routine list (accepted in the plan).

## "Who's doing this?" and runs done together (phase 2b, V141)

Starting a family routine asks who is doing it: everyone this login can log for, with last time's
group ticked. Start starts it for each person ticked. Rules: `.claude/rules/workout-data-model.md`,
"Runs done together".

**Each person keeps their own run; a group key ties them.** The plan asked for "one routine run
that records everyone who took part". A single shared `routine_runs` row was rejected:
`routine_runs.person_id` cascades from `people` and `workout_sets.routine_run_id` is NO ACTION, so
removing one person would have to delete or re-home a run other people's sets hang off, and the
plan already says runs stay with their person. So the device mints one `groupKey` at Start, gives
every picked person their own run key, and every set carries both (`LogSetRequest.routineRun`). The
server stores the group key on each person's run (`routine_runs.group_key`, V141, with a filtered
index). Who took part is "the runs with this group key that have a set", read within the account.

**How each surface reads with several people** (Nate approved, Dec 6):

| Surface | Reads |
|---|---|
| The run | One per person, as before. Each person ends their own on the one end sheet (2a's design), so ending never touches several people at once (#688 is not made worse) |
| "Nth time" | Per person: a run counts for whoever logged a set in it |
| The report endpoint's `people` (no longer on screen since 2026-12-26; "Who has it" is) | The person first, then everyone who did it with them across the report's runs, by name (`RoutineRunService#who`) |
| History's routine line | Unchanged. "with Sam" would need another person's data in History's fingerprint |
| Preselection | `RoutineDto.lastTogether`: the people in the person's latest done run's group (just the person for a run started alone, empty for a routine never done) |

**Starting writes nothing**, so the question and the start are the same in every connectivity mode
(`parity-family-start.spec.ts`). The people come from the auth snapshot and last time's group from
the cached Routines list. A starter who doesn't tick themselves hands the device to the first person
ticked; everyone else not holding the device opens on the first step when they are switched to.

**Where people can't see each other** nobody else is named: `lastTogether` is empty and the report
names the person alone, even for runs done together before the practice went private. The picker
itself is never offered there (family routines aren't either).

**Saving a routine refreshes every person's held Routines list** (`useRoutines`' refetch,
`refetchType: 'all'`), so a routine made Family is on everyone's list on this device before the
signal goes. Without it the person not on screen kept a list without the routine, and their routine
card had nothing to show offline.

## Timed routines (phase 3, V142-V143)

A **Timed** switch beside Family makes a routine run like an interval app: each step is a Countdown
(it counts down and moves on by itself) or Until done (it shows the target and waits for a tap),
with its own time, the rest after it and a step note, and everyone's own targets show. Rules:
`.claude/rules/workout-data-model.md`, "Timed routines". Plan: the Claude Doc "Huddle: timed and
cardio steps in routines", Phase 3.

**A type, not a flag (V142).** `routines.routine_type` is `standard` or `timed`. Family is a
property any routine can have; Timed is what kind of routine it is, and its player and review
(phases 4 and 5) will be their own code. A later kind is one more value in the CHECK. The default
`standard` made adding it a metadata change: no row was rewritten.

**What a step shares, on the step (V143).** `routine_exercises` gained `step_mode`,
`duration_seconds`, `rest_after_seconds` and `note`, all nullable. What is personal (each person's
weight and reps) stays in `routine_step_targets`, Phase 2's one home for targets. Rest is stored on
the step rather than as a "Rest" exercise, which would have shown up in the picker, History and
records. One row is one set, so "3 sets of 10" is three steps (the builder's Duplicate). The upper
bounds are the app's min:sec wheel (59:59): the builder reuses the Log screen's
`DurationPickerSheet` rather than a second wheel.

**Older builds keep everything.** An App Store build from before Phase 3 sends no `routineType`
and no step settings. The server reads a missing type as "this build doesn't know", and keeps the
routine's type and every kept step's settings, matched by step id exactly as Phase 1d keeps a step's
identity. A build that sends the type sends every step's settings by position, so what it sends is
the whole truth. Targets were already kept per person by Phase 2's writers.

**Defaults, and the gaps they leave.** The app gives a step its default the moment it is in a timed
routine (cardio 5:00 Countdown, any other Time exercise 0:30, a rep exercise Until done; Nate, Dec
3), and never overwrites a step that already has a mode. Cardio is a list of library names plus a
household exercise with the Cardio muscle, since there is no cardio field (V128 kept the real
muscles for search and the drawing). A Countdown whose time is cleared is the builder's amber "Set
time"; starting the routine warns once ("1 step has no time set", Start anyway) and runs it as
Until done.

**The stepping stone (phase 3).** Before the player, a timed routine opened in today's routine
flow, and the Log screen's Target line showed the step's time, its rest after and its step note
beside the person's own targets ("Target 5:00 · rest 0:30 · Easy pace"). Shown, never prefilled
(`docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`). That line stays for a timed routine
the player is not running.

**Early access (released in Huddle 2.0, like Family).** `EarlyAccessFeature.TIMED_ROUTINES`,
switched on per household like Family until 2.0 released it. The
server refuses turning Timed on without it (409, with a sentence for people); turning it off never
needs it, and a timed routine stays timed and editable if the household loses it.

**What Phase 3 does not do.** The player (phase 4), its review and save (phase 5), any AI connector
change, and builder polish beyond the plan.

## The player (phase 4)

`Start routine` on a timed routine opens a full-screen player at `/app/play`
instead of the routine flow: a 10-second get-ready, then each step and its rest, one segment after
another. A Countdown counts down and moves on; an Until done step shows the target, counts up and
waits for Done. Cues: beeps on the last three seconds (with a haptic), a halfway cue, and a get-ready
cue ten seconds before work, mixed over music. Controls: Back, Pause, Skip, +30s, End (asks once) and
a lock that has to be held to undo. A family run is ONE clock for everyone, each person's own target
under their name; tapping a name opens that person's sheet, to swap an exercise, drop out or add someone (a joiner has no targets in the step
snapshot, so phase 5 falls back to their own last weight).

**Why a wall clock and a device run, not a server one.** The run is a few timestamps
(`utils/timedPlay.js`: the segment, when it started, when it paused, time added) written to
localStorage synchronously on every change (`lib/timedPlayPersistence.js`, per account and login).
Where it is "now" is always worked out from the clock (`catchUp`), so a reload, a kill, a locked phone
or a JS engine frozen in the background all come back to the right step with the right time left;
nothing counts ticks. In the App Store app each step change is also a scheduled local notification
while Huddle is in the background (up to 48), cancelled on return. The player touches no network,
so it runs the same with no signal (`parity-timed-start.spec.ts`,
`parity-player-leave-reopen.spec.ts`).

**Each person still has their own routine run.** Starting goes through `startRoutine` /
`startRoutineTogether` like any routine, so the routine's end, History's routine name, "times done"
and the report work unchanged. The device run only adds the timing.

**No logging in the player (Nate, Dec 4).** It keeps a result per step and person: the seconds it
ran, whether it was skipped (left within 5 seconds), and whether the clock timed it. Phase 5's review
turns those into sets through the ordinary durable log path, so logging inside the player can be
added later through the same save.

**Leaving it.** Minimize returns where the player was opened from, and the session bar becomes the
playing bar (step, time left, pause, a tray with what's next) on every page until the run is
reviewed. The rest timer does not start for anyone in the run, and the Log page shows no routine
card or Target line for them; a set logged there counts for the player's step.

**Interrupted runs.** A phone call pauses it; the app killed comes back where the clock says; a run
waiting on a Done or paused for an hour ends itself at the moment it went idle; End leaves each
person's run stamped with when it ended and waiting for its review; Discard ends everyone's routine
and forgets the run. Starting another routine while one plays asks to open the player first.

## Timed routines: the review and save (Phase 5)

**Starting a timed routine starts the workout.** `TimedPlayContext#start` queues a `START_WORKOUT`
for each person (`POST /people/{id}/sessions/live/start`), which opens the live workout, or joins the
one already open, and ties the person's run to it (`routine_runs.workout_session_id`, V144). It is a
durable write, so it works the same with no signal; the session bar's workout starts at once from the
placeholder, like a first set's.

**The end.** When the run ends the player shows one page with the workout's card (`TimedFinish.jsx`, 2026-12-30) and,
behind its "Log reps" or "Review", the numbers about to be saved (rebuilt from the review hand-off, Duet
with Nate, Dec 11): one person at a time, picked with the app's person pills (none for someone on
their own; only people this login may log for), each exercise ONE line with its rounds together in
the builder's sections and repeat box ("35 lb × 12, 12, 10", "15, 15, 15 reps", "0:20, 0:20, 0:15",
"25×10, 20×10, 20×8 lb"; "–" a round not done, "Skipped" none). Each line is a button that opens a
bottom sheet: the weight once for every round (or, with the "Different weight each round" switch, on a line per round, as the builder draws them), each
round's check and reps or time, and "Don't save any rounds". Numbers start from the time that
actually happened and the person's own targets (never their last set: Nate, Dec 11), else 0 weight
for a bodyweight or timed exercise, else unknown. **An unknown number is marked, never required** (Nate,
Dec 11): the line shows an empty box and "Add", the pill counts it, the bottom bar says "Blanks are fine
to leave", and it is saved as done with that number not recorded. Minimizing
keeps the page on the device, with a "Unsaved routine from 6:10 PM · Review" card on the Log page.
It is never saved without the person, and only one waits at a time, because there is one run per
device. The player expands rounds into one step per round (`playSteps.js`), so each round is its own
row, its own set and its own idempotency key.

**Saving is the ordinary durable log path.** Each ticked step is a `LOG_SET` with the step's own end
time as `clientLoggedAt`, and the idempotency key `review-<runKey>-<step>`, so saving twice, a replay
or a reload never doubles a set. A set already logged on the Log page during the run marked its step
saved (`markStepSaved`), and the review shows it as Saved and never logs it again. Done then
ends the workout of everyone whose open workout holds the run, and asks nothing more; Keep logging leaves them open.

**Never into today's workout (Nate, Dec 7, the decision that mattered most).** A review can be saved
days later, so "the live workout" is the wrong home for its sets. The server places each one in the
run's own workout while the set falls within it (an ended workout is stretched to cover it), else in
the live workout only if the set is not from before that workout began, else in a workout of its own
at the set's time (`WorkoutSessionService#sessionForRoutineSet`). And the client never takes the
answer as the live workout: `LOG_SET` and `START_WORKOUT` promote a session to `liveSession` only
when it has no `endedAt` and the device has not ended it. Without that guard the ended routine
workout would have replaced the session bar's workout on the device.

**What a timed set records.** Every timed set saves its time. Three facts got columns of their own
(V145) rather than overloading existing ones:

- `elapsed_seconds`: how long a rep step took. The plan said `duration_seconds`, but that column
  means "this set is a hold" everywhere (the Time stepper, `isHold`, ranking by seconds), so a rep
  step stored there would have become a hold. It counts as active time (Trends' Time, the
  consistency grid), never as a hold.
- `clock_timed`: a Countdown chose when the hold stopped, so its time never ranks for Longest time.
  The person didn't decide to stop; a 30-second Countdown is not a 30-second max hold.
- `weight_not_recorded`: the weight is unknown. It is stored as 0, but 0 means bodyweight
  everywhere else, so the flag keeps it out of every record and out of volume. It still counts as a
  set and as a workout (Trends' Sets, the grid, times done).
- `reps_not_recorded` (V148, the review hand-off): the reps are unknown. Stored as 0, which would
  otherwise be a failed set, so the flag likewise keeps the set out of every record and out of
  volume, and shows the reps as "—" ("35 lb × —"). V148 also re-covers the two set indexes the stats loads use.

The rules live once per side, `SetMeasures#ranksOnValue` / `#ranksOnWeight` / `#activeSeconds` and
`formulas.js`'s twins, pinned by `shared/record-rules/set-measures-cases.json`. CSV export and import
carry all four as the file's last columns (`import-export.md`, "A timed routine's set facts").

## Rounds and sections (V147)

The builder hand-off (Duet with Nate, Dec 2026) added the shape most workout programs actually
have: a warm-up, a block that repeats, and a cool-down. The invariants are in
`.claude/rules/workout-data-model.md`, "Rounds and sections".

**Why on the routine and the step, not a new table.** A section is one fact about one step, and
rounds and the round rest are facts about the routine; a section table would need its own order,
its own ids for the player and report, and a migration story for every existing routine. Instead
every step defaults to `main` and every routine to one round, so nothing that existed changed.

**Why the server sorts.** Section order is position order with a constraint on top. Builds from
before V147 send no section and cannot reorder across a heading, but a stale draft or a future
client could send a warm-up step after a workout step; the server's stable sort by section rank
keeps the stored order meaningful (the player reads it top to bottom), and the draft does the same
on load.

**Why the switch gates only the start** (released in 2.0, kept as a kill switch). The switch is the same as Timed: a household that
loses early access keeps what it built, and an older build saving such a routine sends no rounds
and no sections, which the server reads as "leave them".

**The total.** `Warm-up + rounds x (Workout + its rests) + (rounds - 1) x round rest + Cool-down`.
A step with no time (Until done) is counted every time it plays (Nate, Dec 13: three in the Workout
over 4 rounds are "plus 12 untimed steps"), and an until-ready
round rest adds nothing, so the bar says "plus N untimed steps and rests until ready" rather than
pretending to know.

**Not yet:** the AI connector's routine listing does not describe sections, rounds or circuits.

## Several circuits, and supersets (V206, V207)

Nate, Dec 27 2026: three rounds of strength and then two of core is one workout, and it took two routines.
Rounds were a fact about the routine, so there could be only one group to repeat.

**Now a table, for the reason there wasn't one.** V147 kept rounds on the routine because one group needed no
order and no ids. Several do: `routine_circuits` has a name, rounds, order, the rest between rounds and the
rest before the next one, and `routine_exercises.circuit_id` says which one a step is in. A warm-up and a
cool-down stay sections: they play once.

**Nothing was converted.** A Workout that is one plain group has no row, and `routines.rounds` still says how
often it plays. So every routine from before reads and saves as it did, and a phone that isn't updated is right
about nearly all of them. One that has several plays each once and says nothing, which is why the "Update
Huddle" line (`NATIVE_MIN_SUPPORTED_BUILD`) goes on when this ships.

**An older app's save keeps the circuits.** It sends no `circuits`, so the server puts them back: a step it kept
stays where it was, and a new one joins the step before it (`RoutineCircuits.complete`).

**A circuit always goes around.** It could also be "One at a time", every set of one exercise and then the next, until
exercises could stand on their own with sets of their own (Nate, 2026-12-28). `one_at_a_time` is still read and played, for
a routine saved while it was there; the builder opens one as separate exercises with the same sets and rests, and
saves it so. A circuit of one exercise goes by that exercise's name.

**A superset is a circuit in a self-paced routine**, with no times or rests of its own: the person's rest
timer starts after its last exercise. Huddle never moves them on ("Are you sure you want to automatically move
someone to the next exercise?"), so Next is what goes around.

**As many reps as possible** in a set time was left out for now, and fits later as another way for a circuit to
end. There is no unused column waiting for it.

