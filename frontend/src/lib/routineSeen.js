import { writtenStep } from '../utils/stepAlternatives';
import { withPlan } from '../utils/planTargets';
import { targetOfStep } from '../utils/programNumbers';
import { resolveExerciseId } from './exerciseIdMap';

// A routine as it was when a run of it was first on the Log screen here, so somebody else's change to it can be said
// before the first set (Duet, 2026-12-31 and again 2027-01-02: a trainer's new weight stood in the boxes unsaid, and a
// set nobody lifted was saved). Nate, 2027-01-02: a heads-up only. What fills the boxes stays as it is.
//
// Kept here and not in the Log screen, which is gone while somebody looks at another tab and the list is read again.
const seen = new Map(); // run key -> { steps, here }

// Each step by its exercise and its numbers. An exercise added offline is the same one once it has its real id.
const stepsOf = (routine) => routine.exercises.map((step) => [writtenStep(step).exerciseId, targetOfStep(withPlan(writtenStep(step)))]);
const inWords = (steps) => JSON.stringify(steps.map(([id, target]) => [String(resolveExerciseId(id)), target]));

/** Whether this run's routine (with its week's numbers, before any swap) is not what it was when first asked. */
export function changedSinceSeen(runKey, routine) {
  const before = seen.get(runKey);
  const steps = stepsOf(routine);
  if (before && inWords(before.steps) === inWords(steps)) return false;
  if (before && !before.here) return true;
  seen.set(runKey, { steps, here: false });
  return false;
}

/** The next change is this device's own, made by whoever is about to see it: nothing to tell them. */
export function changingHere() {
  for (const entry of seen.values()) entry.here = true;
}
