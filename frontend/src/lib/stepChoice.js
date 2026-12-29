import { queryKeys } from '../api/queryKeys';
import { asInstead } from '../utils/stepAlternatives';
import { KEEP_STEP_CHOICE_MUTATION_KEY, dispatchDurableWrite } from './queryClient';

// The exercise somebody does at a routine's step from now on, the step's own for none: from the routine's
// page ("Which one will you do?") and from a swap's "Keep for next time". One queued write in every
// condition, and the routine this device holds shows it at once, so the next start is right with no signal.
//
// Queued first, in the same tap: a review's Save leaves the page straight after, and a reload before the
// write is queued would lose it.
//
// ⚠️ Then the list, once a fetch already in flight is cancelled. It was asked for before this choice, and left
// alone it would land on top and show the old exercise again. The write's own refresh follows it.
export async function keepStepChoice(client, { personId, routineId, stepId, exercise }) {
  dispatchDurableWrite(client, KEEP_STEP_CHOICE_MUTATION_KEY, {
    personId,
    routineId,
    stepId,
    exerciseId: exercise.exerciseId,
    exerciseName: exercise.exerciseName,
    trackingType: exercise.trackingType,
  });
  const queryKey = queryKeys.routines(personId);
  await client.cancelQueries({ queryKey });
  client.setQueryData(queryKey, (list) => showStepChoice(list, { routineId, stepId, ...exercise }));
}

/** The list with this choice on it: at the tap above, and again on any answer while it is queued (routineList.js). */
export function showStepChoice(list, { routineId, stepId, exerciseId, exerciseName, trackingType }) {
  if (!Array.isArray(list)) return list;
  const exercise = { exerciseId, exerciseName, trackingType };
  return list.map((routine) => (String(routine.id) === String(routineId) ? withChoice(routine, stepId, exercise) : routine));
}

function withChoice(routine, stepId, exercise) {
  return {
    ...routine,
    exercises: routine.exercises.map((step) => {
      if (String(step.id) !== String(stepId)) return step;
      const own = String(exercise.exerciseId) === String(step.exerciseId);
      return { ...step, chosen: own ? null : asInstead(exercise) };
    }),
  };
}
