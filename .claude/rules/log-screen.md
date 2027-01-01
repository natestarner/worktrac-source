---
paths:
  - "frontend/src/components/log/**"
  - "frontend/src/components/exercise/**"
---

# Log screen (`ExerciseDetail.jsx`, `LogTab.jsx` and friends)

The densest file in the app for cross-cutting invariants. Each rule below has its full story, tests
and rejected designs under the same topic in `docs/architecture/log-screen.md`: **read that section
before changing the behaviour a rule protects.** Related rules, loaded with their own files:

| Topic | Rule file |
|---|---|
| Records, celebration, session volume, the "Last time" / "Best volume" card | `log-records.md` |
| Weight prefill, the draft stamp, steppers, duration wheel, hold and rest timers | `log-entry.md` |
| Search screen, exercise routes and Back, picker order and bounds | `exercise-picker.md` |
| The timed-routine player, review and follow-along | `timed-player.md` |

## ⚠️ The endpoint you call decides `rest_seconds`

- `POST /api/people/{personId}/live-sets` (real-time logging): rest time **is** computed.
- `POST /api/sessions/{sessionId}/sets` (editing a specific past session): rest is **always null**.

`logSetIntoSession` is only for explicit editing mode; using it elsewhere silently breaks rest times
(`workout-data-model.md`). Live-set writes carry `clientLoggedAt`, so a set synced later keeps an
honest `created_at` and rest gap.

## The three pending-value fallbacks: don't remove them

`contextSessionId` (`liveSession?.id || editingSessionId`) is `null` for a person's **entire**
offline/lie-fi stretch, so every query keyed on it (`sessionSets`, `sessionExerciseNote`,
`exerciseSummary`) never runs then. Three fallbacks close the gap:

1. **`pendingBeforeSession`**: unsynced sets, from the log-set mutation's variables (`useMutationState`).
   Any new set field (such as `durationSeconds`) must be selected in that projection, or it is right
   online and blank in every degraded mode.
2. **`derivedSummary`**: "Last time" / "Best est. 1RM" from the cached `history`
   (`utils/exerciseSummaryFromHistory.js`).
3. **`pendingLiveNote`**: a note from the pending `SAVE_NOTE` variables; newest by **`enqueueSeq`,
   not `submittedAt`** (`offline-internals.md`).

- **The provisional `{ id: null }` liveSession must never count as fresh.** `useLiveSession`'s
  `staleTime` is a function for this; don't flatten it to a number
  (`docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md`).
- **A "no live workout" answer must not erase it while its sets are queued.**
  `lib/liveSession.js#fetchLiveSession` is the one fetcher and keeps it
  (`docs/incidents/2026-11-02-late-live-session-answer-splits-workout.md`).

### Handing a row off those fallbacks must OVERLAP; `tempId` is the hinge

`LOG_SET`'s `onSettled` (`queryClient.js`) seeds the confirmed row from the response, so a set never
disappears between "pending" and "refetched". All of these hold together:

- **The confirmed row carries `vars.tempId`.** It drives both the pending row's exclusion and the
  React key (`set.tempId ?? set.id`). Without it the row flashes and can appear twice.
- **The seed REPLACES a matching optimistic row in place**, never appends.
- **Session promotion is guarded on `mode !== 'session'` and `isSessionEnded`**: a past session is
  not the live one, and a late replay must not resurrect an ended workout.
- **A create the End recorded (`isCreateInEndedWorkout`) marks its session ended BEFORE that guard**
  (`docs/incidents/2026-09-23-end-workout-mid-save-resurrected.md`).
- **No connectivity branch here**: it keys off `data?.set?.id && data?.session?.id`.
  `parity-first-set.spec.ts` samples rows per animation frame.
- **`displaySets` MERGES pending rows by time (`mergeSetsByTime`); it does not prepend them**
  (`docs/incidents/2026-09-30-queued-set-drawn-above-earlier-synced-set.md`).

## Anything derived from `history` must also fold in the unsynced sets on screen

`history` and `exerciseSummary` are only invalidated after a write, which does nothing while paused
or failing, so a value from `history` alone freezes when signal drops. Fold **`displaySets`** (never
`sessionSets`), in **every** connectivity mode. `effectiveBest` (`mergeBestWithLocalSets`) is the
pattern. For any new derived value ask: is it wrong for someone with sets that haven't synced?

- Known gap: the fold is a `max`, so an offline delete or downward edit of the best stays
  stale-high until the outbox drains.
- `mergeBestWithLocalSets` also stamps `sessionStartedAt` from the live session, for the card's date.

## Routine stepping is index-based

A routine may repeat an exercise, so `routineIndex`, `JUMP_TO_ROUTINE_INDEX`,
`NEXT_EXERCISE_IN_ROUTINE` and the card's pictures key on **position, never exercise id**. With adjacent
duplicates "Next exercise" leaves the exercise unchanged, and both write to one set list. Correct.

- **A green check means a set was logged AT that step**, never "it's behind you"
  (`utils/routineProgress.js`, the one derivation). Done = the index is in `routineLoggedSteps`,
  recorded synchronously. An off-script set is recorded the same way, at `stepForOutsideSet`; one for the
  step the Watch has just left, at that step (`routineMovedFrom`).
  **A step with a target number of sets is done at that many**, counted from `routineSets` (sets logged
  at that step in this run, nothing from outside it); its picture reads ×3, 1/3, then the check.
- **⚠️ Never derive it from the workout's sets** (`useSessionEntries`, History): a routine starts fresh,
  a saved set doesn't say when it was logged, and a set leaves the list between its save and the refetch.
- Un-greening is explicit: Remove on "This workout", or deleting the last set logged at that step.
- **In a superset the group's rounds are each step's number of sets, and Next goes around it**
  (`routineLoops.js`, `progressOfRun`): the one way Next goes back. It only stands out softly; it never moves by itself.
- Skipped = not done and before the furthest point reached. Otherwise "Next exercise" only goes forward; with
  nothing ahead there is no Next (the phone bar says Finish). The pictures are the way back.
- A picture's status is in its `aria-label` ("Bench Press, done"), not an `sr-only` span or colour alone.
- **A summary card's date is always on a line of its own** (`CardLabel`), and a card without one keeps that line's room
  (`CardDateRoom`): beside the name it wrapped on small phones and moved Log set as the numbers loaded.
- **On a self-paced routine the target is the summary card's FIRST page** (`TargetPage`) and what each set
  starts from (`log-entry.md`); there is no Target line. Only at the step's own exercise.
- **A suggested weight is an offer on that page, never a prefill** (`utils/suggestedTarget.js`; Nate, 2026-12-26): the set
  opens at the target, and only a tap moves the target itself (`lib/raiseTarget.js`, queued). Never down, never in place
  of the record hint. The write says what the target WAS, so a stale one does nothing. A lift at two steps: only the
  heavier one's (`isHeaviestStep`).
- **Swap changes the exercise at a step, never the step**: `routineSwaps` by position, gone when the routine ends;
  "Keep for next time" also queues the choice (`lib/stepChoice.js`). Sets already logged there still count.
- **The Target line is a TIMED routine's, is text and never prefills**, read by position. It adds time, rest (`restAfter`) and note through `timedSteps.js#formatStepTarget`. No countdown here.
- **While the player runs someone's routine** (`inPlayer`): no routine card, no Target line, no rest
  timer, and a set logged carries the player's step (`playerStepIdFor`). See `timed-player.md`.

### The routine card (`RoutineRunCard.jsx`) and the routine's bar (`layout/RoutineBar.jsx`)

The card renders above both the picker and the exercise, and both are normal mid-routine places, so
nothing in it is gated on `selectedExercise`. `End routine` is reachable from step 1.

- **Exactly one Next is on screen.** It is the bar's, on every tab and at every width. Where the bar
  is taken (`barHasNext` false: a timed run) the card shows its own. No "Up next" panel in the card: Nate
  had it removed (2026-12-26). Change one side and check the other.
- **`End routine` becomes a tinted `Finish routine` only when every exercise has its check.** The
  bar then shows `Finish` at every size, in place of `End workout`. No finish block in the card: Nate
  turned one down.
- **Next is named `Next exercise` (the bar's last is `Finish routine`), never the exercise's name**
  (that is its description), or it collides with the picture of the same name.
- **Next ignores the second half of a double tap** (`useMultiTapGuard`): it would skip an exercise.
- Motion only for a change made while the card is on screen, and never one that delays a tap.

- **`Finish routine`, `End routine` and the bar's `End workout` during a routine open ONE sheet**
  (`EndWorkoutSheet`'s `RoutineActions`, facts from `routineProgress.js#routineQuestion`): "End
  routine & workout", "End routine only", "Back to routine". No second confirm, no toast instead.
  "End routine only" leaves the open exercise alone.
- **Every exercise done (`finished`): it is the workout's own sheet instead** (Nate, 2026-12-26: the
  routine's was "the wrong card"): "End this workout?", its card and headline, "Keep logging" (ends
  the routine only) and "End workout". A timed routine never opens this sheet: it has its own page (`timed-player.md`).
- That sheet always shows the WHOLE workout's card, its records (`workoutHeadline.js#workoutRecords`)
  and no steps card, so nothing follows it but a toast ("Workout done" only asks the household
  question). Two ending sheets in a row is what Nate rejected, twice.
- With no live session, or while editing a past one, only the routine can end (`canEndWorkout`), and
  SessionBar doesn't auto-close the sheet.
- On Finish, "skipped" counts every step not done; on an early End, the card's own count.
- Labels contain each other ("End routine" ⊂ "End routine only"): scope test selectors to the dialog.
- "← Log" and "Progress & history →" sit ABOVE the card and belong to `LogTab`, not `ExerciseDetail`. The second
  opens the exercise's page on Trends (Nate, 2026-12-29), and isn't there until the exercise has a set.

## Creating an exercise selects it SYNCHRONOUSLY

`handleExerciseCreated` gets an optimistic temp row already in both exercise caches.

- **Never await a refetch of either key here**: online it evicts the temp row and drops the person
  back at the picker (`docs/incidents/2026-08-19-exercise-create-navigation-lost-online.md`).
- **The temp->real remapper resolves the open id BEFORE subscribing**, for a create that synced while
  `LogTab` was unmounted. Keep that out of the `selectedExercise` lookup: the id map doesn't re-render.
- **`CREATE_EXERCISE`'s `onSettled` seeds the server row into both keys before invalidating.** An
  invalidation alone unmounts the screen mid-interaction.
- `editableTempIds` gives paused, retrying or errored rows Edit and Delete at once; "Saving…" is
  only for a write's first in-flight attempt.

## The strip under the name (`ExerciseAboutStrip`) and previews

- **Nothing in it waits on data**, so its height is settled at first paint. The steppers sit below it.
- **Under 640px everything above Log set is compact** (Nate, 2026-12-26: Log set was behind the bottom bar
  in Safari): 48px picture, tags beside the muscles or on ONE line under them, the record's set on a line of
  its own. A hairline parts the tags from the muscles (Nate: "clearly delineate"); it goes when they wrap.
  From the start, not after the first set: shrinking on the tap would move Log set under the thumb.
- Only the muscles are the About button; the tags after them are plain text. Long names show whole, smaller.
- Muscles, picture (`imageKey`) and video come from the CATALOG row, looked up by id and passed in.
  Absent fields are empty, never an error. The picker row carries none of them.
- The picture is a pointer shortcut only (`aria-hidden`, `tabIndex={-1}`): a second named "About"
  control would collide in tests.
- How-to / Note / Customize keep their long `aria-label`s verbatim; tests select by them. Avoid new
  labels containing another's text ("Done", "Male" inside "Female").
- No How-to button without a video or a bar to load. **One button, one sheet**: About shows muscles, How-to the
  video, and under it the plates. **Never scroll from inside a sheet**: iOS scrolls the page behind it.
- The video loads nothing until "Play the video", plays through `/embed/youtube.html`, and stops by
  unmounting. Its offline sentence is on `resilience.md`'s register.
- **The plates are worked out on the device** (`utils/plates.js`, `PlateBar.jsx`) from the weight on screen, this
  person's bar (Customize, V199) and the household's plates (owner only, V198). Never a number on Log itself, never on
  the Watch (Nate, 2026-12-26). No number beside the drawing repeats a plate's, and no clip is drawn.
  Change plates are off, and closed in the list, until a household adds some; alone they keep the full gym set.
- Body drawings show only when `hooks/useMuscleMap.js` says so (off by default). Names always show.
  Components default to OFF. `PERSON_DEFAULTS.bodyFigure` stays per device.
- "Add muscles worked" opens Customize; not for library exercises or temp rows. `onMusclesSaved`
  patches the cached catalog in place, never builds it.
- **Preview** (`ExercisePreview.jsx`): its button's name never contains the exercise's name (use
  `aria-describedby`); one dialog at a time (the routine editor draws it inside its own); read-only.

## Layout

- **The landscape layout needs `min-width: 640px`**, not just `orientation`: a phone keyboard makes a
  portrait page "landscape" and the form collapsed to 0px. Same for any height-based query
  (`docs/incidents/2026-11-27-brave-keyboard-collapses-log-form.md`).
- The empty sets column (`.log-sets-empty`) shows only in that layout and not while loading. A test
  for "the list is showing" looks for `.log-sets-list`, not the "This workout" heading.

## "Working out now" (`WorkingOutNow.jsx`, `utils/workingOutNow.js`; Nate, 2026-12-29)

- What the others on THIS phone have open, first on the Log page of somebody with nothing open. **Never with an
  exercise, a routine or a past workout open**: two people taking turns must not see their own screen change.
- **No numbers cross over**: "Join in" opens their own screen. Not said where people can't see each other
  (`membersSeeEveryone`), for a timed routine (`JoinRow` has those), or an hour after somebody was last on screen.
- Switching to somebody with nothing open starts at the top of the page (`AppShell`), where the card is.
- Its `key` differs from the shelf's beside it: two siblings with one key left the last person's card up.

## Editing a past workout

- **The wrapper `<section>` and body `<div>` always render; only classes toggle**, or the picker and
  exercise remount and lose state.
- **It is a page of its own under a dark bar** (Nate, 2026-12-30): no names, no tabs (`AppShell`'s `editingPast`),
  "Editing Mon, Dec 28" and Done always in view (`PastWorkoutHeader`), never "Today", and "Add set to Mon, Dec 28"
  on the button. A workout of today says its time. With an exercise open only the bar stays (`slim`).
- `PastSessionTimes.jsx` (the Date and time sheet) is one gated write on Save. The day and Start
  move the whole workout; End moves only the end (`endIsoFor`). It saves nothing when half-typed
  (`validity.badInput`), which would clear the length. No End and no Delete while in progress.
- **It closes on every way out**: another screen or a reload (`AppShell`, `keepsPastWorkoutOpen`), a
  person switch and a routine start (the reducer). Left open, the next set meant for today went into the
  old workout. So the app never reloads itself for an update while it is open.
- **No routine mixes with it**: `LogTab` offers none to start, and puts a running one away until Done.
- **Its sheet and "Log a past workout" ask with the same rows, `WorkoutWhen.jsx`**; the button stays in
  view in `.when-foot`.
- **Delete workout waits for the outbox** (`hasUnsyncedWrites`), then leaves only after the server
  answers.
- **`UPDATE_EDITING_SESSION` takes a `personId` and checks the session id**, so a late answer can't
  reopen the frame or land on another person.
