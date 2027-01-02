---
paths:
  - "frontend/src/components/log/ExerciseDetail*"
  - "frontend/src/components/log/WeightRepsStepper*"
  - "frontend/src/components/shared/Duration*"
  - "frontend/src/components/shared/EditSetModal*"
  - "frontend/src/components/layout/SessionBar*"
  - "frontend/src/components/layout/PersonPillBar*"
  - "frontend/src/context/UIContext*"
  - "frontend/src/hooks/useHoldRepeat*"
  - "frontend/src/utils/restTarget*"
  - "frontend/src/utils/formulas*"
---

# Entering a set: prefill, steppers, timers

Full story, tests and rejected designs: `docs/architecture/log-screen.md`, from "Weight prefill" to
"The rest timer counts UP".

## Weight prefill: prior session's set at this index, else today's last set, else blank

**Never a timed routine's sets while there are others** (`exerciseSummaryFromHistory.js#startingSession`): those weights are
lighter and the routine keeps them itself. "Last time" still shows them.

**A set with a target in a self-paced routine starts at its target, always** (Nate, 2026-12-25), laid over
the rule below by `formulas.js#prefillWithTarget`: a blank half falls through to it, and an extra set past the
last starts at the last target (Nate, 2026-12-29). It feeds `prefill`, so a typed number still wins. **A routine changed
by somebody else before the first set is said, never undone** (`lib/routineSeen.js`; Nate, 2027-01-02). The Watch has
the same rule (`WatchWorkout.draft`), and asks for a weight nothing can fill in (`Draft.needsWeight`): no number,
Log set off and reading "Enter a weight".

`utils/formulas.js#computePrefillDraft`. The carry-forward never overrides the set-index walk.

- **A 0 marked `weightNotRecorded` / `repsNotRecorded` is unknown, never a number to offer.** Each number
  falls back on its own, ending at `lastKnownNumbers`. "Last time" skips workouts with none
  (`setHasNumbers` = `SetMeasures#hasNumbers`; change both sides).

- **What blank means depends on `load_type`** (from the CATALOG row, passed in as `loadType`):
  - `bodyweight`: blank shows **0** under "Added"; Log set is one tap.
  - `external` (default, and any unknown value): em dash, highlighted box, **Log set disabled and
    reading "Enter a weight"**, with a hint under it (`emptyWeightHint`: "Enter 0 for bodyweight", but not on
    a machine, cable or dumbbells, and "Count the bar too" on a barbell). It is text below Log
    set, outside its `ReadOnlyWrap`, so nothing moves when it goes.
  - Only blank is affected (`needsWeight`). 0 still means bodyweight downstream; records never read
    the load type.
- **The effect reads `displaySets`, never `sessionSets`** (empty for a whole outage), and is declared
  below it.

### The draft is stamped, and the stamp decides

`weightDraft`/`repsDraft` are per person but describe one exercise; `draftExerciseId`,
`draftSetCount` and `draftSource` say which. Incident:
`docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`.

- **A typed number goes with its workout** (`forgetDraft`, at every End on this device; Nate, 2027-01-02), and never at a change of units.
- **Never paint the stored draft without checking the stamp.** `shownWeight`/`shownReps` are derived
  **during render** (draft while `userOwnsDraft`, else `prefill`, else `null`). The effect only records.
- Check `draftExerciseId` on both switch paths: the picker remounts, a routine step does not.
  `key={exercise.id}` fixes neither.
- **Re-seed on `displaySets.length > draftSetCount`, never `!==`** (the count is briefly 0 on reload).
- **One `SET_DRAFT` writes both numbers and the whole stamp.** No partial writes.
- **Only an exercise change or an added set may re-seed over `source: 'user'`**; never a refetch.
- **A temp→real id swap is NOT an exercise change**: compare through `resolveExerciseId` both sides.
- **Nothing above Log set may come or go during a tap on it** (`useHeldDuringTap`): leaving the box commits the
  number, and a line that brought in moved the button before the click landed, so nothing was logged.
  The summary cards and their placeholders are held too, and the placeholders don't wait for the summary
  once History says the exercise was never logged.
  A stepper's note waits for any press to end (`useHeldDuringAnyTap`), and the button's
  "Set 2 logged" takes no pointer events: Safari sends no click when the pressed element is gone by the lift
  (`docs/incidents/2026-12-28-log-set-missed-taps.md`).
- **Never log a number that isn't on screen.** Log set is disabled while weight, reps or time is blank
  (`missing`), saying which to enter once it is known that nothing can fill it in. `weightValue`,
  `repsValue` and `durationValue`'s defaults are only where stepping starts. A bodyweight move without
  added weight isn't missing one.
- **An emptied box is not 0 and not unknown** (Nate, 2026-12-26): the draft keeps `EMPTIED` (`''`), nothing
  fills it in, and Log set asks for the number. Added weight on a bodyweight move is the exception: 0.
  Edit set works the same way, with Save asking.
- A number still `null` in a `user` draft falls through to `prefill`: they set the other one first.
- The value is a real `<input>` that **selects its text on focus** and commits on blur/Enter, not per
  keystroke. **Every number box in the app uses `useSelectOnFocus`** (WebKit needs its `mouseup` guard).

## What a number box takes (`utils/typedNumber.js`)

`WeightRepsStepper` and `TargetField` refuse a keystroke they can't use and say why. **Nothing typed is
ever changed on the way out**: no letter becomes 0, no 5.5 becomes 6. A comma is a decimal point, or a
thousands mark before three digits (a weight has at most two decimals). Reps are `whole`, up to 999.

**What is saved is what the box shows.** `e2e/tests/number-boxes.spec.ts` types into every box and reads the
request; `numberBoxes.test.js` fails when a box is added that isn't in it. On the Watch, limits belong in
`WatchWorkout.Draft`, never in `log` or `change` (`WatchTests/main.swift`).

## Reps or Time: `isDuration = exercise.trackingType === 'duration'`

- `handleLogSet` sends exactly one measure: `reps: 0` + `durationSeconds`, or `reps` + `null`.
- Best-set ranking goes through **`formulas.js#outranks`**, never `comparableLb` (0 for every hold).
- **Time opens a picker (`onPick`, `DurationPickerSheet`); Weight and Reps don't.** A keypad can't
  type `m:ss`. The field stays an `<input readonly>`: a button would lose its "Time" name.
  `onPick` is off while `holdRunning`.
- `DurationWheel`'s keyboard support (arrows, Home/End, PageUp/Down, digits) is required, and e2e
  drives it. `EditSetModal` renders the wheel inline: never a sheet over a modal.
- **Only Done commits the sheet**; X and Escape discard. **No footer Cancel**: buttons are exactly
  Close, Clear, Done, with Clear and Done equal halves.
- **`0:00` means unset and commits as `null`** on the Log screen. Don't clamp in the wheel, on the way
  out, or disable Done. Tapping `−` off the bottom also clears.
- **A HELD `−` stops at `DURATION_STEP`** (`holdFloor`); only a deliberate tap clears. ⚠️ Keep
  `next <= 0 ? null : next`: `useHoldRepeat`'s backstop depends on it.
- `EditSetModal` has no blank: `0:00` is reachable but Save is disabled below the minimum.
- **Every commit path respects `MIN_HOLD_SECONDS`**, `handleLogSet`'s clamp included: a 0 is a 400,
  and a definitive 4xx discards the set for good.
- Formatting (`formatRestTime`) and parsing (`parseDuration`) of `m:ss` stay in step.
- Start/Stop timer is `variant="dark"`; `secondary` disappears on this card.

## Distance beside time (`distanceStyle`, from the CATALOG row)

- With no history both start blank and Log set reads "Enter a time": nothing is made up.
- The distance is optional and has no "+ Add". Emptied or stepped to 0 it is null.
- Units and the vest switch live in Customize and store nothing: the unit follows the last set, so
  they work offline.
- Both numbers are always one size (`.stepper-pair--distance`). The Time box opens no keyboard, so it is
  left out of the rule that hides the bottom bars.

## Timers are wall-clock, never counted ticks

iOS suspends timers when the screen locks. Starts are persisted through `AppStateContext`, so the
post-deploy reload resumes them.

- **Stop fills the Time field; it does not log.**
- The shared ticker samples every 200ms; both updaters return `current` unchanged when the shown
  second hasn't moved; the interval exists only while `hasActiveTimers`. Change none alone.
- **Rest counts UP to a target**, never down. `targetSeconds` is snapshotted at `startRestTimer`
  (through `utils/restTarget.js`), never re-derived from the open exercise.
- **10-minute ceiling**: a capped timer stays in the map but leaves `hasActiveTimers` false; a start
  already past it is discarded on resume.
- Both rest numbers come from `UIContext`, never `sessionSets` (no query runs offline).
- **Resume covers EVERY person** (`selectRestTimersByPerson`; `SET_REST_TIMER` takes a `personId`). A
  one-person household can't reproduce this bug.
- **Ending a rest clears the memory AND persisted copies in one step** (ending a workout, starting a
  hold), or the next mount resurrects it.
- No +30s, −15s or Skip: logging the next set restarts it.
