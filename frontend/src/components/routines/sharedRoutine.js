import { stepAsDone } from '../../utils/stepAlternatives';

// Is this routine of the person's own a copy of the shared routine behind `code`? (Duet loop 3, S5.)
// Matched on the source's live link code (RoutineDto.sourceShareCode), so a copy reads "In your
// routines" whatever it is now called. A list cached before that field existed (it is absent, not
// null) falls back to round 2's match: the same name, marked as from the same sharer.
export function isCopyOf(routine, { code, sharedBy, name }) {
  if (!routine) return false;
  if ('sourceShareCode' in routine) return routine.sourceShareCode != null && routine.sourceShareCode === code;
  return routine.sourceName != null && routine.sourceName === sharedBy && routine.name === name;
}

// A shared routine (SharedRoutineDto) in the shape the routine page draws (RoutinePage's PageBody):
// the same name, type, rounds and steps, with each step's exercise looked up from a map built here,
// since the viewer's own catalogue may not hold the sharer's exercises. A shared step carries a NAME,
// never an exercise id (ids are the sharer's household's), so the same exercise twice is one key, as
// the routine page counts it ("an exercise used twice counts once"). Pure.
export function routineFromShared(shared) {
  const exerciseById = new Map();
  const keyOf = ({ exerciseName, imageKey, trackingType, primaryMuscles, countsTowardMuscles, distanceStyle, loadType }) => {
    const key = `shared:${trackingType ?? ''}:${exerciseName}`;
    // The muscles and measure are what a workout type is suggested from (utils/workoutType.js), and the load type
    // what says "No equipment"; an alternative
    // has none, and is replaced by the step that has them.
    const held = exerciseById.get(key);
    if (!held || (!held.primaryMuscles && primaryMuscles)) {
      exerciseById.set(key, { id: key, name: exerciseName, imageKey: imageKey ?? null, trackingType, primaryMuscles, countsTowardMuscles, distanceStyle, loadType });
    }
    return key;
  };
  const exercises = (shared?.exercises ?? []).map((step, i) => {
    const key = keyOf(step);
    // The plan's sets and reps, where the link shows them (V226). Never a weight.
    return stepAsDone({
      id: `shared-${i}`,
      exerciseId: key,
      exerciseName: step.exerciseName,
      section: step.section,
      stepMode: step.stepMode,
      durationSeconds: step.durationSeconds,
      restAfterSeconds: step.restAfterSeconds,
      note: step.note,
      circuitId: step.circuitId ?? null,
      alternatives: (step.alternatives ?? []).map((other) => ({ exerciseId: keyOf(other), exerciseName: other.exerciseName, note: other.note })),
      plan: step.plan ?? null,
    });
  });
  const routine = {
    id: `shared-${shared?.code ?? ''}`,
    name: shared?.name ?? '',
    routineType: shared?.routineType,
    rounds: shared?.rounds,
    roundRestSeconds: shared?.roundRestSeconds,
    roundRestUntilReady: shared?.roundRestUntilReady,
    circuits: shared?.circuits,
    family: false,
    tags: shared?.tags,
    suggestedTagOff: shared?.suggestedTagOff,
    cover: shared?.cover ?? null, // absent from a server before covers
    exercises,
  };
  return { routine, exerciseById };
}
