// A week's own numbers (ProgramDto.Workout): what a person aims for in ONE workout of a program. Everything that
// shows or runs a workout started from a program reads the routine these return, so no screen has to know the week
// changed anything. Pure.
//
//   targets  the person's own (V223), standing in for the targets they have in its routine
//   plan     the program's own sets and reps for it (V227), standing in for the routine's plan. A person's own
//            targets in the routine are never put aside for them (utils/planTargets.js).

import { targetIn } from './formulas';
import { planByStep, withPlan } from './planTargets';
import { planOf } from './programPlan';
import { stepAsDone, writtenStep } from './stepAlternatives';
import { roundsAt, stepTargetText, timedTargetText } from './timedSteps';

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
 * The routine with a workout's numbers over its own; a step they say nothing of keeps its own. The person's are for
 * the step's own exercise, so somebody doing an alternative keeps the sets and reps and never the weight, whatever
 * target they have for it. `weekTarget` marks a step whose target is the week's.
 */
export function withWeekTargets(routine, workout) {
  const { targets, plan } = workout ?? {};
  if (!routine?.exercises || !(targets?.length > 0 || plan?.length > 0)) return routine;
  const byStep = new Map((targets ?? []).map((t) => [t.stepId, t]));
  const planned = planByStep(plan);
  return {
    ...routine,
    exercises: routine.exercises.map((step) => {
      const written = writtenStep(step);
      const own = byStep.get(written.id);
      const weekPlan = planned.get(written.id);
      if (!own && !weekPlan) return step;
      const week = {
        ...written,
        ...(own ? { ...targetOfStep(own), ownTarget: true, alternativeTargets: [] } : {}),
        ...(weekPlan ? { plan: weekPlan } : {}),
      };
      return stepAsDone(own || withPlan(week) !== week ? { ...week, weekTarget: true } : week);
    }),
  };
}

/** A workout's own numbers in a line, "35 lb × 10, 4 sets", for the builder's row (Nate, 2027-01-01), or null for none. */
export function ownNumbersText(routine, { targets, plan }, exerciseOf, unit = null) {
  const week = withWeekTargets(routine && { ...routine, exercises: routine.exercises.map((step) => ({ ...writtenStep(step), chosen: null })) }, { targets, plan });
  const says = (week?.exercises ?? []).filter((step) => step.weekTarget).map(withPlan).map((step) => {
    const args = [targetIn(step, unit), exerciseOf(step.exerciseId), roundsAt(week, step)];
    return timedTargetText(...args) ?? stepTargetText(...args);
  }).filter(Boolean);
  return says.length > 0 ? says.join(', ') : null;
}

/** The exercises the weeks still to come have a weight of their own for (Nate, 2027-01-01). */
export function plannedExercises(program, routines) {
  const left = program ? planOf(program).weeks.flatMap((w) => w.slots).filter((slot) => !slot.state) : [];
  const steps = left.flatMap(({ workout }) => withWeekTargets(routines.find((r) => r.id === workout.routineId), workout)?.exercises ?? []);
  const hasWeight = (t) => t.targetWeight != null;
  return new Set(steps.filter((step) => step.weekTarget && (hasWeight(step) || step.targetSets?.some(hasWeight))).map((step) => step.exerciseId));
}

/** The workout of a program a run was started from (programEntries.js#runSlot), while it still holds that routine. */
export function workoutOfSlot(programs, slot, routineId) {
  const program = slot && programs?.find((p) => p.id === slot.programId);
  return program?.workouts.find((w) => w.id === slot.workoutId && w.routineId === routineId) ?? null;
}

/** A routine as this person does it in the workout it was started from. The same object with no numbers there. */
export function routineForSlot(routine, slot, programs) {
  return routine && slot ? withWeekTargets(routine, workoutOfSlot(programs, slot, routine.id)) : routine;
}
