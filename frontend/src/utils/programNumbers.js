// A week's own numbers (ProgramDto.Workout `targets`, V223): what a person aims for in ONE workout of a program,
// standing in for the targets they have in its routine. Everything that shows or runs a workout started from a
// program reads the routine these return, so no screen has to know the week changed anything. Pure.
//
// Only their own ever stand in. `ownTargets: false` is somebody else's sets and reps, which the program's builder
// starts from and nothing else reads: a person's own targets in the routine are never put aside for them.

import { stepAsDone, writtenStep } from './stepAlternatives';

/** What a target is made of, on a routine's step and in a week's numbers alike. */
export const targetOfStep = ({ targetWeight = null, targetReps = null, targetRepsMax = null, targetUnit = null, targetSets = null, targetSetCount = null }) => ({
  targetWeight,
  targetReps,
  targetRepsMax,
  targetUnit,
  targetSets,
  targetSetCount,
});

/**
 * The routine with these numbers over its own; a step they say nothing of keeps its own. They are for the step's
 * own exercise, so somebody doing an alternative keeps the sets and reps and never the weight, whatever target
 * they have for it. `weekTarget` marks such a step.
 */
export function withWeekTargets(routine, targets) {
  if (!routine?.exercises || !(targets?.length > 0)) return routine;
  const byStep = new Map(targets.map((t) => [t.stepId, t]));
  return {
    ...routine,
    exercises: routine.exercises.map((step) => {
      const written = writtenStep(step);
      const week = byStep.get(written.id);
      return week ? stepAsDone({ ...written, ...targetOfStep(week), ownTarget: true, weekTarget: true, alternativeTargets: [] }) : step;
    }),
  };
}

/** The workout of a program a run was started from (programEntries.js#runSlot), while it still holds that routine. */
export function workoutOfSlot(programs, slot, routineId) {
  const program = slot && programs?.find((p) => p.id === slot.programId);
  return program?.workouts.find((w) => w.id === slot.workoutId && w.routineId === routineId) ?? null;
}

export const ownWeekTargets = (workout) => (workout?.ownTargets ? workout.targets : null);

/** A routine as this person does it in the workout it was started from. The same object with no numbers there. */
export function routineForSlot(routine, slot, programs) {
  return routine && slot ? withWeekTargets(routine, ownWeekTargets(workoutOfSlot(programs, slot, routine.id))) : routine;
}
