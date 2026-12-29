import { queryKeys } from '../api/queryKeys';
import { RAISE_TARGET_MUTATION_KEY, dispatchDurableWrite } from './queryClient';

// A suggested weight taken on the Log screen, or its Undo: this person's target at one step goes from
// `from` to `to` ({ weight, reps, unit }) for the exercise they do there. One queued write in every
// condition, and the routine this device holds shows it at once, so the set opens at it with no signal
// and the Watch, which reads the same list, gets it too.
//
// Queued first and patched after a fetch in flight is cancelled, for stepChoice.js's two reasons.
export async function raiseTarget(client, { personId, routineId, stepId, exercise, from, to }) {
  dispatchDurableWrite(client, RAISE_TARGET_MUTATION_KEY, {
    personId,
    routineId,
    stepId,
    exerciseId: exercise.exerciseId,
    exerciseName: exercise.exerciseName,
    from,
    to,
  });
  const queryKey = queryKeys.routines(personId);
  await client.cancelQueries({ queryKey });
  client.setQueryData(queryKey, (list) => showRaisedTarget(list, { routineId, stepId, exerciseId: exercise.exerciseId, to }));
}

/** The list with this target on it: at the tap above, and again on any answer while it is queued (routineList.js). */
export function showRaisedTarget(list, { routineId, stepId, exerciseId, to }) {
  if (!Array.isArray(list)) return list;
  return list.map((routine) => (String(routine.id) === String(routineId) ? withTarget(routine, stepId, exerciseId, to) : routine));
}

function withTarget(routine, stepId, exerciseId, { weight, reps, unit }) {
  const raised = { targetWeight: weight, targetReps: reps, targetUnit: unit };
  return {
    ...routine,
    exercises: routine.exercises.map((step) => {
      if (String(step.id) !== String(stepId)) return step;
      if (String(step.exerciseId) === String(exerciseId)) return { ...step, ...raised };
      return {
        ...step,
        alternativeTargets: step.alternativeTargets?.map((t) => (String(t.exerciseId) === String(exerciseId) ? { ...t, ...raised } : t)),
      };
    }),
  };
}
