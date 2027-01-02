import { isWorkingSet } from './formulas';
import { loopAt, nextAround } from './routineLoops';
import { WARMUP, isTimedRoutine, sectionOf, stepSetCount } from './timedSteps';

// Which steps of a running routine are done, which were skipped, and where "Next exercise" goes.
// One derivation, so the picture strip, the Next/Finish panel, the bottom bar and the finish question cannot disagree.
//
// A step is DONE only when a set was actually logged for it -- not because it is behind the
// current position:
//
//   - `loggedSteps`: the step indexes a set was logged AT (AppStateContext's routineLoggedSteps),
//     recorded synchronously at the tap. By position, because that is what tells the two bench
//     positions of "bench, row, bench" apart -- sets are stored per exercise per session, so the
//     session alone cannot say which position a set belongs to.
//   - A set logged outside the routine while it runs (its exercise opened from the picker) is recorded
//     the same way, at the step `stepForOutsideSet` names.
//
// ## A routine starts fresh (Nate, 2026-12-26)
//
// ⚠️ Never derive "done" from the workout's sets. An exercise done earlier in the same workout, by hand or
// in another routine, came up checked before anything was done in this one, and a set from History doesn't
// say when it was logged. The workout's list also LOSES a set for a moment as it syncs (its LOG_SET
// leaves the queue before `history`'s refetch lands), which counted the step just logged as skipped.
// Taking sets away is explicit instead: Remove on "This workout" un-records the exercise's steps
// (LogTab), and deleting a step's last set on the exercise screen un-records that step.
//
// ## A step with a number of sets (a self-paced target, V180)
//
// It is DONE when that many sets have been logged AT it in this run: `loggedSets` ([{ id, stepId }],
// AppStateContext's routineSets), and nothing from outside the routine counts toward it. `sets[idx]` says
// how far along each step is: { logged, of }, `of` null where the first set does it. A step with some of
// its sets is neither done nor skipped, wherever it is: stopping early is the person's call.
//
// A set marked as a warm-up (`warmup` in `loggedSets`) counts for nothing here, except at a step in the
// warm-up, which is what those sets are for (countsAt).
export function routineProgress(routineExercises, currentIndex, loggedSteps, loggedSets = [], setCounts = []) {
  const setsAt = routineExercises.map((step) => (step.id == null ? [] : loggedSets.filter((s) => s.stepId === step.id)));
  const recorded = new Set(loggedSteps.filter((idx) => !setsAt[idx]?.length || setsAt[idx].some((set) => countsAt(routineExercises[idx], set))));
  const sets = routineExercises.map((step, idx) => {
    const here = setsAt[idx].filter((set) => countsAt(step, set)).length;
    // Recorded by a build that kept no sets: at least the one.
    return { logged: Math.max(here, recorded.has(idx) ? 1 : 0), of: setCounts[idx] ?? null };
  });
  const done = sets.map(({ logged, of }) => (of == null ? logged > 0 : logged >= of));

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

// Whether a set logged at a step counts toward doing it. At one in the routine's warm-up every set does,
// marked or not: they are all saved as warm-ups (Nate, 2026-12-28).
export function countsAt(step, set) {
  return isWorkingSet(set) || sectionOf(step) === WARMUP;
}

// A running routine's progress from what a screen holds: the routine, and AppState's routineIndex,
// routineLoggedSteps, routineSets and routineLeftAt. The ONE way LogTab's routine card and the session bar's
// routine question (useRunningRoutine) derive it, so the two can never count a step differently.
//
// ## In a superset or circuit (routineLoops.js)
//
// Every step's number of sets is the group's rounds, and Next goes around the group as long as it is being
// done. Next on its last exercise with nothing logged in it since last time around leaves it instead, so
// stepping through a routine always gets to its end. `ready`: a set was logged here and nobody is behind, so
// Next is what's left to do.
export function progressOfRun(routine, { routineIndex, routineLoggedSteps, routineSets, routineLeftAt }) {
  const progress = routineProgress(
    routine.exercises,
    routineIndex,
    routineLoggedSteps,
    routineSets,
    isTimedRoutine(routine) ? [] : routine.exercises.map((step, i) => loopAt(routine, i)?.rounds ?? stepSetCount(step)),
  );
  const loop = loopAt(routine, routineIndex);
  if (!loop?.around) return progress;
  const since = setsSince(routineSets ?? [], routineLeftAt?.[routineIndex]);
  const loggedHere = loop.steps.filter((i) => since.some((set) => set.stepId === routine.exercises[i].id));
  const here = loggedHere.includes(routineIndex);
  const around = loggedHere.length > 0 ? nextAround(loop, routineIndex, progress.sets.map((s) => s.logged)) : null;
  // The round being done: still the last one's while its set has just gone in.
  const round = Math.min(loop.rounds, Math.max(1, progress.sets[routineIndex].logged + (here ? 0 : 1)));
  return {
    ...progress,
    round: { number: round, of: loop.rounds },
    ready: here && (around?.ready ?? true),
    ...(around ? { nextIndex: around.index } : {}),
  };
}

// The sets logged after one, warm-ups aside. All of them when it was never recorded, or was deleted since.
function setsSince(sets, id) {
  return sets.slice(sets.findIndex((set) => set.id === id) + 1).filter(isWorkingSet);
}

// The step a set logged outside the routine counts at (its exercise opened from the picker, not at the
// current step), or null: where that exercise's work already went, else its first position. Null too for a
// step with a number of sets, which counts only the sets logged at it.
export function stepForOutsideSet(routine, progress, exerciseId) {
  const positions = routine.exercises.flatMap((step, idx) => (step.exerciseId === exerciseId ? [idx] : []));
  const index = positions.find((idx) => progress.sets[idx].logged > 0) ?? positions[0];
  return index == null || progress.sets[index].of != null ? null : index;
}

// The routine question's facts (EndWorkoutSheet's routine form): "3 of 5 done", the exercises passed over, and whether a step has a set in it (`hadSets`: a run the server counts, so the sheet
// has something to report). With nothing left ahead (Finish), the step on screen is passed over too, so
// every step with no set counts. One function, so the routine card's Finish / End routine and the
// session bar's End workout during a routine ask exactly the same question.
export function routineQuestion(routine, progress) {
  const total = routine.exercises.length;
  const doneCount = progress.done.filter(Boolean).length;
  const passedOver = (idx) => (progress.nextIndex == null ? !progress.done[idx] && progress.sets[idx].logged === 0 : progress.skipped[idx]);
  const doneHere = new Set(routine.exercises.filter((_, idx) => progress.sets[idx].logged > 0).map((step) => step.exerciseId));
  return {
    name: routine.name,
    status: `${doneCount} of ${total} done`,
    // Null for one that was done at another of its steps.
    skipped: routine.exercises.flatMap(({ exerciseId }, idx) => (passedOver(idx) ? [doneHere.has(exerciseId) ? null : exerciseId] : [])),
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
