// What the iPhone tells the Apple Watch: who is training, the steps of their routine, and the numbers
// already filled in for each set. The Watch works from this alone, with the phone locked and this page
// frozen, so it holds everything a whole routine needs and nothing that has to be asked for.
//
// Built from what this device already holds, so it is the same in every connectivity mode.
import { formatTarget } from './formatSet';
import { convertWeight } from './formulas';
import { deriveLastSession } from './exerciseSummaryFromHistory';
import { isTempExerciseId, resolveExerciseId } from '../lib/exerciseIdMap';
import { isBodyweightLoad } from './exerciseLoad';
import { isTimedRoutine } from './timedSteps';
import { resolveRestTargetSeconds } from './restTarget';

export const WATCH_PLAN_VERSION = 1;

// The numbers the Watch fills in come from the same two places as the Log screen's
// (formulas.js#computePrefillDraft): last time's sets, then today's last one. It gets both lists and
// walks them itself, since it logs sets this page doesn't know about yet.
const setFacts = (unit) => (set) => ({
  weight: Math.round((convertWeight(Number(set.weight ?? 0), set.unit || 'lb', unit) ?? 0) * 100) / 100,
  reps: set.reps ?? 0,
  seconds: set.durationSeconds ?? null,
  // Tells the Watch which of these it logged itself.
  at: Date.parse(set.createdAt ?? set.loggedAt) || null,
});

function stepFor(step, { exercisesById, history, liveSessionId, entries, unit }) {
  const exerciseId = resolveExerciseId(step.exerciseId);
  const exercise = exercisesById[exerciseId] ?? exercisesById[step.exerciseId];
  const last = deriveLastSession(history, exerciseId, liveSessionId);
  const today = entries.find((e) => resolveExerciseId(e.exerciseId) === exerciseId)?.sets ?? [];
  return {
    stepId: step.id ?? null,
    exerciseId,
    name: step.exerciseName ?? exercise?.name ?? 'Exercise',
    hold: exercise?.trackingType === 'duration',
    bodyweight: isBodyweightLoad(exercise?.loadType),
    target: formatTarget(step),
    last: (last?.sets ?? []).map(setFacts(unit)),
    today: today.map(setFacts(unit)),
  };
}

/** A routine the Watch can run: self-paced, and every exercise known to the server. */
export function runsOnWatch(routine) {
  const steps = routine?.exercises ?? [];
  return steps.length > 0 && !isTimedRoutine(routine) && steps.every((s) => !isTempExerciseId(resolveExerciseId(s.exerciseId)));
}

/**
 * One person's part of the plan. `active` is their routine on this device ({ run, index, loggedSteps }),
 * or null; `routines` the ones they could start.
 */
export function watchPerson({ person, color, unit, active, routines, history, liveSessionId = null, entries = [], exercises = [], asksWho = false }) {
  const exercisesById = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const context = { exercisesById, history, liveSessionId, entries, unit };
  const usable = routines.filter(runsOnWatch);
  const current = active?.run ? usable.find((r) => String(r.id) === String(active.run.routineId)) : null;
  return {
    id: person.id,
    name: person.name,
    color,
    weightStep: Number(person.weightIncrement ?? 2.5),
    secondsStep: Number(person.durationIncrementSeconds ?? 5),
    rest: person.restTimerEnabled !== false,
    restTarget: resolveRestTargetSeconds({ person }),
    active: current ? { run: { ...active.run, routineId: current.id }, index: active.index, logged: active.loggedSteps } : null,
    routines: usable.map((r) => ({
      id: r.id,
      name: r.name,
      family: asksWho && r.family === true,
      steps: r.exercises.map((s) => stepFor(s, context)),
    })),
  };
}
