---
paths:
  - "backend/src/main/java/com/worktrac/backend/routine/**"
  - "backend/src/main/java/com/worktrac/backend/explore/**"
  - "backend/src/main/java/com/worktrac/backend/cover/**"
  - "frontend/src/components/covers/**"
  - "frontend/src/components/routines/**"
  - "frontend/share-preview/**"
  - "frontend/src/utils/timedSteps*"
  - "frontend/src/utils/timedReview*"
  - "frontend/src/utils/groupRun*"
  - "frontend/src/components/timed/TimedReview*"
---

# Routines: order, builder, circuits, runs, family, timed, sharing

Each rule's full story, decisions and tests are under the same heading in
`docs/architecture/data-model-reference.md`: **read that section before changing what a rule
protects.** The player: `timed-player.md`. Following: `docs/architecture/follow-along.md`.

## Order

- Listed by `sort_order`, then `id`. **A new routine or copy goes on TOP** (the TARGET person's
  `min - 1`). `RoutineListOrder` is the only class that reads or writes a position.
- `findListedFor` joins two searches (UNION), never ORs in one WHERE, which scans every household's, and
  has a statement each for households that share and those that don't. Steps and exercises come in the same
  statement; a list's alternatives, circuits and tags are read by routine id (`RoutineListOrder#listed`),
  never by their SUBSELECT.
- **The list's statements carry `LOOP JOIN` and `FORCESEEK` hints. Keep them**: without them lower read a whole
  table once per target, 21 seconds a list. `RoutineListQueryCostTest` pins all of this.
- **Reorder takes the person's WHOLE list**, family routines included, else 400. It has its own
  endpoint. `RoutineDto` doesn't expose `sortOrder`.
- Test ordering by creating AFTER a reorder; anything else passes against a column stuck at 0.
- **The ⋯ is one menu, `useRoutineMenu`**, on the card and on the routine's page; every delete goes through
  `useDeleteRoutine`. After one, the page goes back to the list it came from, else to Routines.
- A copy onto its own person's list is renamed server-side (`copyName`). That is Duplicate; Copy to… shows only with others.
- **Nothing is changed, updated or deleted while somebody is doing it**, a routine or a program with it in (Nate,
  2026-12-31: disallow it): `RoutinesInUse` refuses for every device, `useDoingIt` says it first. Swap, targets and a
  raised weight are part of doing it and stay allowed. What a device holds of a run outlives its workout: ask
  `lib/runUnderWay.js` whether it is still going, there and for Start.
- **Reordering is a MODE**, gated on the way IN, with a local draft and one PUT on Done. A failed
  commit keeps the draft; an unchanged order writes nothing; a person switch drops it. Drag listeners
  go on the grip only; keep the hand-rolled arrow keys.

## The builder is a page, and everything on it is the person's draft

- **All of it lives in `PERSON_DEFAULTS.routineDraft`** (`routineDraft.js`, pure), changed only through
  `UPDATE_ROUTINE_DRAFT` as a function of the CURRENT draft. An unreadable draft is no draft.
- One draft per person; one with changes is never replaced without asking.
- **Rows are occurrences with their own keys**, never exercise ids; keys are never reused.
- **Targets ride along on every save**, or a rename wipes them. On a self-paced routine their boxes
  are open from the start and say "(optional)", on the row too (Nate, 2027-01-01); opening them changes nothing. On a timed one they
  are one quiet "Your targets: Add" row until asked for (`splitTargets`, `listLength`).
- **A range of reps** (V221, `target_reps_max`, "6 to 8") is the reps plus a top, null for one number. A save without
  the field keeps it while the reps stay the same (`TargetValues#over`). `StepTargets.jsx` is the one set of boxes.
- A step's note and hold time show on Log in a self-paced routine too, not only in the player.
- **Look exercises up with the CATALOG row winning** over the person's list, which has no picture or
  muscles.
- The add screen adds in the order ticked and doesn't take focus. Builder screens hide the chrome.
- `api/routines.js#routineBody` names every field sent: add new ones there.
- Equipment is read from the name (`utils/exerciseEquipment.js`).
- **"Save as a routine" only fills the draft** (`workoutDraft.js`, `useSaveAsRoutine`; the end-workout card and a
  workout's ⋯ in History). Sets are kept; the weights only while the draft is Timed; reps never. It opens in every mode: Save is the gated part.
- **"Do it again"** (`lastWorkout.js`, `DoItAgainPage.jsx`, `/app/log/again/<session>`) is the same draft, drawn as a
  routine that isn't saved yet. Start saves it online (`createRoutine` can't replay), then starts the saved one.
- **Replace** puts another exercise in a step's place (`routineDraft.js#replaceRowExercise`): a new step to the server, so
  nobody else's target or choice comes along; the person's own carry as to an alternative.
- Toasts drop in at the top (`.toast`), clear of the bar. Feedback inside a sheet is a line, never a toast.

- **The builder starts simple** (Nate, 2026-12-27): what a routine doesn't use sits behind one "More options" line
  (`MoreOptions.jsx`) and shows on the page once used; on an exercise, unused things are "Add" rows. Never
  drop a control to make it calmer. Boxes are `BuilderBoxes.jsx`, a box's settings `CircuitSheet.jsx`.

## Circuits and supersets (V206, V207)

- **One plain circuit has no row**: `routines.rounds` says it, as before V206. Rows in `routine_circuits` exist only
  for several, or one that is named, over 10 rounds, or self-paced and repeating. With several,
  `routines.rounds` is 1. `RoutineCircuits` is the one writer and reader on the server.
- **Null `circuits` in a save keeps them** (older apps); `[]` is none. A step names its circuit by place in the
  list. A step without one, where there are circuits, belongs to the one before it.
- **`timedSteps.js#groupsOf` is the one reader in the app**: sections, circuits, names and rounds. Never read
  `routine.rounds` or `circuitId` on a screen.
- **A circuit always goes around** (Nate, 2026-12-28): straight sets are exercises on their own with `Sets`. `oneAtATime` is
  from before that; it still plays, and `draftItems.js#straightSetsApart` opens it as separate exercises. Don't offer it.
- **Self-paced: `routineLoops.js`.** Nothing moves anybody (Nate). Next goes around, and leaves once nothing was
  logged in the group since last time around; the rest starts after its last exercise. The Watch repeats
  these rules (`WatchWorkout.around`, `rests`): change both.
- **Timed and self-paced say and place the same things the same way** (Nate, 2026-12-28): a difference comes from
  the clock. **Two exercises are a superset, three or more a circuit, in both** (Nate, 2026-12-29); a typed name wins,
  and with fewer than two it is "Superset/circuit" (`timedSteps.js#circuitName`, the one place). The main list is always headed "Workout", with a warm-up or cool-down beside it or not (Nate),
  which both kinds of routine have, added the same two ways (Nate, 2026-12-28).
  Switching Timed changes nothing but the clock, through a save too: sets become the target and back, and the rest between
  them stays on its circuit, hidden (`draftItems.js#setsAsTargets`, `draftSwitching.test.js`).
- **Only a circuit has a box; an exercise on its own is a plain row**, several sets of it too (Nate, 2026-12-28).
  A new one comes from More options, for both kinds: an empty box last in the Workout, to add to or drag into (Nate).
  It is `draft.emptyCircuit`, not one of `draft.circuits`, and is never saved.
  `timedSteps.js#isLoose` says which; `joinLoose` makes neighbours one list on every screen. It is still a circuit when
  saved. `boxed` marks one being made with a single exercise, in the draft only.
- **Moving, sets and removing go through `draftItems.js`**, which keeps every rest and target. Every place an exercise
  can go has a way in without dragging: each list's Add button, and "Superset/circuit" on its sheet (`placeRow`).
- At most 20 rounds, a 30-character name, and 500 played steps (400 over that).
- **More options is the one place that makes a circuit or superset** (Nate, 2026-12-28). "Superset/circuit" on an
  exercise's sheet only moves it between the ones there are, and shows only when there is one.

## Tags and the workout type

- **Tags are the household's exercise tags** (`routine_tags`, V203; `RoutineTags` the one writer); the nine workout
  types are ordinary tags with reserved names. Null `tags` or `suggestedTagOff` in a save keeps them.
- **Huddle's suggestion is worked out, never stored** (`utils/workoutType.js`, the one home); `suggested_tag_off`
  (V204) says it was taken off. The two lists of names (JS and `RoutineTags`) change together.
- **A link, Explore and any copy from one carry workout types only, never a household's own words.** Tags are
  not in `contentOf`: changing one is no update for copies.

## Runs and stable step ids

- **Steps keep their ids across an edit** (`RoutineService#keepSteps`). Never go back to
  clear-and-rebuild. An unknown step id is a new step, never a 400.
- **The DEVICE names a run**; the server opens it on the first set carrying the key. One watcher in
  `AppStateProvider` sends `END_ROUTINE_RUN`: don't add a second.
- **`routineRun` can never refuse a set.** Live sets only.
- **The server decides a set's step** (`stepOf`): 0 (`NOT_IN_ROUTINE`) is what History shows as "Also in
  this workout"; null means unknown, and stays with the routine.
- **A run that ends with no sets gives the workout's name back** (`end`, under the live-session lock); a late set names it again.
- Routine and step ids on a run are soft references; the run keeps the routine's NAME.
- The report endpoint's `others` (who else has it, by copy or as a family routine) needs VIEW_OTHER_PEOPLE. It is all
  this app reads there now; a routine's page is in `trends.md`. The rest stays for installed apps.
- A run counts once it has a set. On Free the RUNS shown are clamped; the COUNT never is.

## Family routines and targets

- `is_family` shares the routine with the household only where `membersSeeEveryone`. Runs, sets and
  targets stay per person.
- **Every Family routine belongs to the account's primary person** (`FamilyRoutines`, V175), whoever
  made it: nobody's removal can take it. Its maker is `created_by_user_id`, never the owner. Turning
  Family off gives it to the person whose list it was turned off from.
- **Who may change it: `RoutineService#mayChange`** (creator, owner, Trusted, or whoever may write its
  person), else 403. `RoutineDto.editable` carries the answer.
- **Null in a request means "leave it"** (`family`, `routineType`, rounds, sections): older builds
  don't send them. With no type sent, never write step settings.
- **`RoutineTargets` is the one writer of `routine_step_targets`**, the one home for targets. Of the
  old `routine_exercises` columns only `target_reps` lives, as the first set of the plan (below). Nothing
  touches another person's row.
- **A different target per round: `routine_step_target_sets` (V176) holds rounds 2 and up**, round 1 stays
  on the target row. `targetSets` null in a save keeps them (older apps), unless that step's one target
  changed; `[]` clears them. Read `data-model-reference.md`, "A different target each round".
- **A self-paced target has a number of sets: `routine_step_targets.set_count` (V180), 1 to 20.** In a save,
  `targetSetCount` null keeps it (older apps) and 0 clears it. Sets 2 and up use the V176 rows. A set is a
  goal, never a step: Next works at any count. **`timedSteps.js#stepTarget` is the one reader.**
- **Two routine writes queue offline: `KEEP_STEP_CHOICE` and `RAISE_TARGET`** (a suggested weight taken, or its Undo). Both
  answer 204 for a step that has gone. A raise moves a target only if it still reads `from`, and never makes one.
- **`people.suggest_weights` (V197) null means nobody chose**: on, except for a trainer's client. `PersonService#suggestsWeights`
  is the one rule; a client can't turn it on (403).
- **`routine_run_targets` (V181) keeps each target as it was that day**, copied by the server
  for every step when the run opens, never rewritten. Nothing reads it yet. An offline workout keeps the
  targets the server has when it syncs. **All of a run's rows are written together** (`RoutineRunTargetWriter`),
  never with `saveAll`, which is one trip a set (`RoutineRunTargetsTest`).
- **`routine_run_plans` (V185, V186) keeps what the routine HELD at the start**: steps, exercises, rounds, times and
  the person's own choice, one per person and VERSION, shared by every run until it changes
  (`routine_runs.plan_id`). `RoutineRunPlans` is the one writer; never rewrite a plan or fill in a null one.
  Nothing reads it yet. A new thing a step is judged by goes in `RoutineRunPlan.Step`.
- **Alternatives belong to the ROUTINE** (`routine_step_alternatives`, V182, a note each); **which one a person
  does is theirs** (`routine_step_choices`, V183, `RoutineChoices` the one writer; no row: the step's own).
  A choice never enters `contentOf`, a copy, a link or a client's routine. Null `alternatives` in a save keeps them.
- **A target is per exercise** (`routine_step_targets.exercise_id`, V184; null: the step's own). With none for a
  chosen exercise, sets and reps carry, **weight never**, reps never between a hold and reps.
- **`utils/stepAlternatives.js` is the only place that puts a choice on a step.** Screens that run a routine read
  `stepAsDone` / `routineAsDone`; the builder reads `writtenStep`. An alternative's note replaces the step's (`noteFor`).
  The DTO's old fields stay the step's own.
- **The routine's own sets and reps are its PLAN** (`PlanTarget`, V226; a program week's, V227), never a weight. They
  follow the maker's targets at a SAVE of the routine, never a raise or `saveTargets`. Read "A plan's sets and reps" in
  `data-model-reference.md` before touching them.
- **`utils/planTargets.js` is the only place a plan becomes a Target.** Own reps win whole; Log opens at last time, or
  at the plan's reps the first time; the review never fills them in; nothing raises them (Nate, 2026-12-28).
- The DTO's old target fields are the person's own, else on a family routine the plan's first reps, for older apps.
- Sharing places a row on every other list; unsharing deletes them. `person_id` is a soft reference, so
  `PersonService.remove` cleans up targets and positions. `created_by_user_id` is cleared before a
  login is deleted.
- `FAMILY_ROUTINES` and `TIMED_ROUTINES` are released to everyone but stay as kill switches. Turning a
  feature ON needs the flag; keeping or turning it off never does.

## Runs done together

- **Each person has their OWN run; `groupKey` ties them.** Never one shared run row. A bad key is
  dropped, never a 4xx.
- Who took part = runs with that key THAT HAVE A SET, inside the account.
- The "Who's doing this?" sheet follows the live list until a box is touched. It shows only for a
  Family routine with the feature, shared visibility and two or more people this login can write.
- History never names the others: that would enter its fingerprint.

## Timed routines, rounds and sections

- `routine_type` is a TYPE, not a flag. Shared settings live on the step; one row is one set.
- Turning Timed off keeps the times and rests, hidden.
- **`timedSteps.js` is the one home** for defaults, rests, totals, summaries and the Target line. No
  rest after a section's last step.
- What can wait for a tap has one switch, Countdown / Until done (Until ready for a rest), and the wheel shows only
  under Countdown, never at 0:00. Switching keeps the time (`CircuitSheet.jsx#CircuitTimeSheet`; Nate, Dec 28).
- A Countdown with no time warns at Start and runs as Until done; nothing is saved.
- Say "Step note", never just "Note" (`coaching.md`). Both kinds of routine have it.
- Each circuit of the Workout repeats its own rounds; warm-up and cool-down play once. Steps are read in section order on both
  sides. The player expands each round into its own steps.
- Known: the step sheet jitters when Safari's keyboard opens; undiagnosed.

## The review's save

- Sets go into the RUN's workout (`workout-data-model.md`). **The client never promotes that answer to
  the live workout**: only a session with `endedAt == null` not named by `isSessionEnded`.
- Starting a timed routine starts or joins the workout (`START_WORKOUT`). Discard ends it only if the
  routine opened it and nothing is in it.
- **Weight and reps come ONLY from the person's OWN target**, never their last set, another person's
  target or the plan's reps, which the player shows (`target.plan`) and the review still asks for.
- **An unknown number is marked, never required**: `weightNotRecorded` / `repsNotRecorded`, never a
  plain 0. **Only an unknown weight is asked for** (`lineNeeds`): where just reps are missing the line shows the timer's
  time and an optional "Log reps", and nothing counts it as missing (Nate, 2026-12-29).
- Each write is keyed `review-<runKey>-<step>`. A review is never saved without the person.

## Following on your own phone

- **The starter's phone owns the clock; the server only relays** a versioned snapshot. No timing and no
  step-log table on the server.
- **The hand-off ends nobody's routine** (`handOffRoutineRun`, `handedOffRuns`).
- Invitations go once per person per group. Every read is account-scoped and person-checked.
- "Finished on their own" is a column beside `left`, never a fourth state: older builds read unknown
  states as following.

## Sharing by link and Explore

A program's sharing is `programs.md`; both use the same parts.

- A link is `share_code`: 10 random characters from `SecureRandom`. Stopping clears it; sharing again
  makes a new one. The URL comes from the server.
- **Who may share: `RoutineService#mayShare`** (`canShare`), enforced server-side. Not a routine a
  trainer assigned. The ⋯ and the routine's page both show Share by it, with one `ShareSheet`.
  Notes go out with it, and the preview reads the public endpoint.
- **A dead link is always a 404**, never a 403.
- **Add makes one copy, never a second** (`alreadyHad`). `source_*` ids are not foreign keys. Unknown
  exercises go through `ExerciseService.add`.
- **Add never asks who for** (Nate, 2026-12-29): it is the person on screen, named on the button, so a shared page
  STAYS on a person switch (`AppShell.jsx`). "Share with family" (`ShareAfterAdding`) shows only right after adding
  (`state.justAdded`), by the builder's Family rule (`canShareWithFamily`).
- `routines.version` moves only when CONTENT changes (`contentOf`).
- **Updates to a copy are the person's choice, never automatic** (`RoutineUpdateService`). The list and
  the update share one matching (`RoutineChanges`); kept steps keep their rows. `updateAvailable` is
  filled only by the list, and `RoutineLinks` is the one "is it live" rule.
- **`/r/*` is routed to the preview function only by the deploy step** (`frontend/share-preview/`),
  never in `staticwebapp.config.json`: without the function every shared link would 404.
- **An exercise's picture, muscles, load type and video travel too**, at Add and by update (`SharedExercises`;
  `exercise-library.md`). The shared page shows no video: it comes with adding it.
- **Sharing off for a household** (`accounts.sharing_off`, V231, set by an admin) is part of `RoutineLinks`, `mayShare` and
  `ProgramService.canShare`. Copies stay. "Report this routine" is on every shared page but your own (`ReportLink`).
- Explore shows only live routines the configured Huddle login made and an admin switched on; unset
  hides it.
- **Cover photos** (`cover/`, V232-V234; Nate, Dec 28): framed ONCE for card and page. The photo is kept whole and
  `Framing` is a point and a zoom, one row per place, falling back to `ALL`: a place's own framing needs no new upload,
  column or crop. Always 16:9 (`utils/coverPhoto.js`). A `creator_photos` row never changes: a new photo or framing is
  a new row, so a copy keeps its own until "Update my copy". A copy's gallery row is never `shown`, and its link gives out
  no photo. Removing one takes it from nobody. Never show part of one, and a stuck download is asked for again
  (`CoverPicture.jsx`). Story: `data-model-reference.md`, "Cover photos".
- Public reads, previews and Add are rate-limited (429), each with its own budget.
