// The sets and reps a routine itself asks for (RoutineExerciseDto `plan`, V226) and a program's week asks for
// (ProgramDto.Workout `plan`, V227): whoever wrote it planned them, for everyone doing it. Never a weight.
//
// They are the Target of a person with no reps of their own there, on every screen (Nate, 2026-12-28). A person's
// own targets win, whole; where all they have is a weight, or a number of sets, the plan's reps go with it.
//
// What a plan's numbers do NOT do is fill in a set: they say what to aim for, not what was done. Log starts at what
// the person last did, and at the plan's reps the first time (`openingTarget` below); a timed routine's review
// still asks (playSteps.js keeps them apart from a person's own); nothing raises them. `planTarget` on a step marks
// one whose reps are the plan's.
//
// This is the ONE place that puts the two together. Pure.

const setsOf = (t) => t.targetSets ?? [];
const hasReps = (t) => t.targetReps != null || setsOf(t).some((set) => set.targetReps != null);

const NONE = { targetWeight: null, targetReps: null, targetRepsMax: null, targetUnit: null, targetSets: null, targetSetCount: null };

/** One target with the plan's sets and reps where it has no reps. Null when the plan adds nothing to it. */
export function overPlan(own, plan) {
  if (!plan || hasReps(own)) return null;
  const reps = plan.sets ?? [];
  const count = own.targetSetCount ?? plan.setCount ?? null;
  if (reps.length === 0 && count === (own.targetSetCount ?? null)) return null;
  const setAt = (i) => {
    const { targetWeight = null, targetUnit = null } = setsOf(own)[Math.min(i, setsOf(own).length - 1)] ?? own;
    const planned = reps[Math.min(i, reps.length - 1)];
    return { targetWeight, targetUnit, targetReps: planned?.reps ?? null, targetRepsMax: planned?.repsMax ?? null };
  };
  const differing = Math.max(setsOf(own).length, reps.length);
  return {
    ...setAt(0),
    targetSets: differing > 1 ? Array.from({ length: differing }, (_, i) => setAt(i)) : null,
    targetSetCount: count,
  };
}

// A plan's sets as one comparable list: one entry where they are all the same.
const listOf = (count, sets) => {
  const each = sets.map(({ reps = null, repsMax = null }) => `${reps ?? ''}-${repsMax ?? ''}`);
  return JSON.stringify([count ?? null, new Set(each).size < 2 ? each.slice(0, 1).filter((reps) => reps !== '-') : each]);
};

/**
 * The plan where it is somebody else's to change, else null: whoever plans the routine has the same numbers as their
 * own, and clearing theirs clears the plan. What a builder shows under a person's own.
 */
export function planBeneath(own, plan) {
  if (!plan) return null;
  const sets = own.targetSets?.length > 0 ? own.targetSets : [own];
  const theirs = listOf(own.targetSetCount, sets.map((t) => ({ reps: t.targetReps, repsMax: t.targetRepsMax })));
  return theirs === listOf(plan.setCount, plan.sets ?? []) ? null : plan;
}

/** A step as the routine has it, with what the person aims for there: their own target, else the plan's. */
export function withPlan(step) {
  const target = step?.plan ? overPlan(step.ownTarget === false ? NONE : step, step.plan) : null;
  return target ? { ...step, ...target, ownTarget: true, planTarget: true } : step;
}

/**
 * The target a set opens at (timedSteps.js#targetForNextSet), or null: the person's own whole, and of a plan's only
 * what isn't its reps, unless they have never done any (`hasHistory` false) and there is nothing better to say.
 */
export function openingTarget(target, next, hasHistory) {
  return target?.plan && next && hasHistory ? { ...next, targetReps: null, targetRepsMax: null } : next;
}

/**
 * A target in the timed player ({ weight, unit, reps, repsMax }, playSteps.js) as the fields the text is made from.
 * There a plan's reps are beside the person's own, `plan: { reps, repsMax }`, never in their place: the review fills
 * `reps` in, on whichever phone it is, a follower's older build too.
 */
export const shownPlayTarget = (target) => ({
  targetWeight: target?.weight,
  targetReps: target?.reps ?? target?.plan?.reps,
  targetRepsMax: target?.reps != null ? target.repsMax : target?.plan?.repsMax,
  targetUnit: target?.unit,
});

/** A shared page's or a program's plan by step, for `withPlan`: from [{ stepId, setCount, sets }]. */
export const planByStep = (plan) => new Map((plan ?? []).map(({ stepId, setCount, sets }) => [stepId, { setCount, sets }]));
