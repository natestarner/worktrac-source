import { isWorkingSet } from './formulas';
import { isTimedRoutine, stepSetCount } from './timedSteps';

// Which steps of a running routine are done, which were skipped, and where "Next exercise" goes.
// One derivation, so the picture strip, the Next/Finish panel, the bottom bar and the finish question cannot disagree.
//
// A step is DONE only when a set was actually logged for it -- not because it is behind the
// current position:
//
//   - `loggedSteps`: the step indexes a set was logged AT (AppStateContext's routineLoggedSteps),
//     recorded synchronously at the tap. A recorded step is done, full stop. By position, because
//     that is what tells the two bench positions of "bench, row, bench" apart -- sets are stored per
//     exercise per session, so the session alone cannot say which position a set belongs to.
//   - `loggedExerciseIds`: the exercises with at least one set in this session (useSessionEntries).
//     Used ONLY to credit a set logged outside the routine while it runs (from the picker): it has no
//     step, so it credits the exercise's FIRST position -- unless some position
//     of that exercise already has a logged step, in which case the routine knows where that
//     exercise's work went.
//
// ## A step with a number of sets (a self-paced target, V180)
//
// It is DONE when that many sets have been logged AT it in this run: `loggedSets` ([{ id, stepId }],
// AppStateContext's routineSets), and nothing from outside the routine counts toward it. `sets[idx]` says
// how far along each step is: { logged, of }, `of` null where the first set does it. A step with some of
// its sets is neither done nor skipped, wherever it is: stopping early is the person's call.
//
// A set marked as a warm-up (`warmup` in `loggedSets`) counts for nothing here: a step whose only sets are
// warm-ups is not done.
//
// ⚠️ Don't make a recorded step ALSO require its exercise to be in `loggedExerciseIds`. It reads
// like the way to un-do a step whose sets were deleted, but useSessionEntries briefly LOSES a set
// the moment it syncs: its LOG_SET leaves the pending list on success, and `history` only has it
// once its refetch lands (the same window SessionSummary's mayHaveServerRows describes). Online,
// finishing a routine in that window counted the step just logged as skipped. Removing an
// exercise from "This workout" un-records its steps explicitly instead (LogTab), and deleting a
// step's last set on the exercise screen un-records that step.
export function routineProgress(routineExercises, currentIndex, loggedSteps, loggedExerciseIds, loggedSets = [], setCounts = []) {
  const setsAt = routineExercises.map((step) => (step.id == null ? [] : loggedSets.filter((s) => s.stepId === step.id)));
  const recorded = new Set(loggedSteps.filter((idx) => !setsAt[idx]?.length || setsAt[idx].some(isWorkingSet)));
  const sets = routineExercises.map((_, idx) => {
    const here = setsAt[idx].filter(isWorkingSet).length;
    // Recorded by a build that kept no sets: at least the one.
    return { logged: Math.max(here, recorded.has(idx) ? 1 : 0), of: setCounts[idx] ?? null };
  });
  const done = routineExercises.map((step, idx) => {
    if (sets[idx].of != null) return sets[idx].logged >= sets[idx].of;
    if (recorded.has(idx)) return true;
    if (!loggedExerciseIds.has(step.exerciseId)) return false;
    const positions = [];
    routineExercises.forEach((other, i) => {
      if (other.exerciseId === step.exerciseId) positions.push(i);
    });
    return positions[0] === idx && !positions.some((i) => recorded.has(i) || setsAt[i].length > 0);
  });

  // "Skipped" means passed over: not done, and before the furthest point reached -- the later of
  // the current step and the last done one. Going back to fill in an earlier step therefore leaves
  // the steps between it and that furthest point reading as skipped, not as upcoming.
  const furthest = Math.max(currentIndex, done.lastIndexOf(true));
  const skipped = done.map((isDone, idx) => !isDone && sets[idx].logged === 0 && idx !== currentIndex && idx < furthest);

  // Forward only. Wrapping back to earlier skipped steps would mean a routine with a deliberately
  // skipped step could never reach "Finish routine" -- the pills are how you go back.
  let nextIndex = null;
  for (let i = currentIndex + 1; i < done.length; i++) {
    if (!done[i]) {
      nextIndex = i;
      break;
    }
  }

  return { done, skipped, nextIndex, sets };
}

// A running routine's progress from what a screen holds: the routine, AppState's routineIndex,
// routineLoggedSteps and routineSets, and the workout's session entries (useSessionEntries, still-queued sets
// included). The ONE way LogTab's routine card and the session bar's routine question
// (useRunningRoutine) derive it, so the two can never count a step differently.
//
// A routine starts fresh: only sets logged since it began count (Nate, 2026-12-26). One done earlier in
// the same workout, by hand or in another routine, came up checked before anything was done in this one.
// `routineRun` is the run (AppStateContext), absent on one started by an older build, which counts them all.
export function progressOfRun(routine, { routineIndex, routineLoggedSteps, routineSets, routineRun }, sessionEntries) {
  const began = Date.parse(routineRun?.startedAt ?? '');
  const inThisRun = (set) => isWorkingSet(set) && !(set.loggedAt && Date.parse(set.loggedAt) < began);
  return routineProgress(
    routine.exercises,
    routineIndex,
    routineLoggedSteps,
    new Set(sessionEntries.filter((entry) => entry.sets.some(inThisRun)).map((entry) => entry.exerciseId)),
    routineSets,
    isTimedRoutine(routine) ? [] : routine.exercises.map(stepSetCount),
  );
}

// The routine question's facts (EndWorkoutSheet's routine form): "3 of 5 done · 1 skipped", and whether a step has a set in it (`hadSets`: a run the server counts, so the sheet
// has something to report). With nothing left ahead (Finish), the step on screen is passed over too, so
// every step with no set counts. One function, so the routine card's Finish / End routine and the
// session bar's End workout during a routine ask exactly the same question.
export function routineQuestion(routine, progress) {
  const total = routine.exercises.length;
  const doneCount = progress.done.filter(Boolean).length;
  const untouched = progress.done.filter((isDone, idx) => !isDone && progress.sets[idx].logged === 0).length;
  const skippedCount = progress.nextIndex == null ? untouched : progress.skipped.filter(Boolean).length;
  return {
    name: routine.name,
    status: `${doneCount} of ${total} done${skippedCount > 0 ? ` · ${skippedCount} skipped` : ''}`,
    hadSets: doneCount > 0 || progress.sets.some((s) => s.logged > 0),
    // Every step done: the sheet is then the workout's own (EndWorkoutSheet).
    finished: total > 0 && doneCount === total,
  };
}

// Steps as the routine card and the bottom bar draw them: the exercise's CATALOG row (its picture;
// the routine's own step carries none), named as the routine names it. A step whose exercise the
// catalog doesn't have still draws, with the app's dumbbell (ExerciseThumb).
export function stepExercise(step, catalog) {
  if (!step) return null;
  const row = catalog?.find((e) => String(e.id) === String(step.exerciseId));
  return { ...(row ?? { id: step.exerciseId }), name: step.exerciseName ?? row?.name ?? '' };
}
