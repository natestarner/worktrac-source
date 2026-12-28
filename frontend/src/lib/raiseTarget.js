import { queryKeys } from '../api/queryKeys';
import { RAISE_TARGET_MUTATION_KEY, dispatchDurableWrite } from './queryClient';

// This person's target at one step goes from `from` to `to` ({ weight, reps, unit, sets? }; `sets` only where they
// differ) for the exercise they do there: a suggested weight taken on the Log screen, its Undo, or the weights a
// timed routine's review keeps for next time (utils/nextWeights.js). One queued write in every
// condition, and the routine this device holds shows it at once, so the set opens at it with no signal
// and the Watch, which reads the same list, gets it too.
//
// Queued first and patched after a fetch in flight is cancelled, for stepChoice.js's two reasons.
export async function raiseTarget(client, move) {
  return raiseTargets(client, [move]);
}

// Several at once, for the same person: one redraw of the list, not one for each.
export async function raiseTargets(client, moves) {
  if (moves.length === 0) return;
  for (const { personId, routineId, stepId, exercise, from, to } of moves) {
    dispatchDurableWrite(client, RAISE_TARGET_MUTATION_KEY, {
      personId,
      routineId,
      stepId,
      exerciseId: exercise.exerciseId,
      exerciseName: exercise.exerciseName,
      from,
      to,
    });
  }
  const queryKey = queryKeys.routines(moves[0].personId);
  await client.cancelQueries({ queryKey });
  client.setQueryData(queryKey, (list) => moves.reduce((shown, { routineId, stepId, exercise, to }) =>
    showRaisedTarget(shown, { routineId, stepId, exerciseId: exercise.exerciseId, to }), list));
}

/** The list with this target on it: at the tap above, and again on any answer while it is queued (routineList.js). */
export function showRaisedTarget(list, { routineId, stepId, exerciseId, to }) {
  if (!Array.isArray(list)) return list;
  return list.map((routine) => (String(routine.id) === String(routineId) ? withTarget(routine, stepId, exerciseId, to) : routine));
}

function withTarget(routine, stepId, exerciseId, { weight, reps, unit, sets = null }) {
  const raised = { targetWeight: weight, targetReps: reps, targetUnit: unit, targetSets: sets };
  return {
    ...routine,
    exercises: routine.exercises.map((step) => {
      if (String(step.id) !== String(stepId)) return step;
      if (String(step.exerciseId) === String(exerciseId)) return { ...step, ...raised, ownTarget: true };
      const others = step.alternativeTargets ?? [];
      const has = others.some((t) => String(t.exerciseId) === String(exerciseId));
      return {
        ...step,
        alternativeTargets: has
          ? others.map((t) => (String(t.exerciseId) === String(exerciseId) ? { ...t, ...raised } : t))
          : [...others, { exerciseId, targetSetCount: null, ...raised }],
      };
    }),
  };
}
