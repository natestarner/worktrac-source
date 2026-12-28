import { describe, expect, it } from 'vitest';
import { openingTarget, planBeneath, withPlan } from './planTargets';
import { stepAsDone } from './stepAlternatives';
import { stepSetCount, stepTarget, stepTargetText, targetForNextSet } from './timedSteps';

// Nate, 2026-12-28, on "Should a shared plan show its sets and reps to everyone doing it?": "Yes, show them as the
// target", with "Log still starts at what each person last did, or at the plan's reps the first time. Weights stay
// personal."
const PLAN = { setCount: 4, sets: [{ reps: 6, repsMax: 8 }] };
const LADDER = { setCount: 3, sets: [{ reps: 12 }, { reps: 10 }, { reps: 8 }] };
const none = { id: 1, exerciseId: 10, exerciseName: 'Bench Press', targetWeight: null, targetReps: null, targetUnit: null, targetSets: null, targetSetCount: null, ownTarget: false };
const text = (step) => stepTargetText(stepAsDone(step), { loadType: 'external' });

describe("a plan's sets and reps", () => {
  it('are the Target of somebody with none of their own, and count as its sets', () => {
    expect(text({ ...none, plan: PLAN })).toBe('4 sets · 6–8 reps');
    expect(text({ ...none, plan: LADDER })).toBe('12, 10, 8 reps');
    expect(text({ ...none, plan: { setCount: 3, sets: [] } })).toBe('3 sets');
    expect(stepSetCount(stepAsDone({ ...none, plan: PLAN }))).toBe(4);
    expect(text({ ...none, plan: null })).toBeNull();
  });

  it('give way whole to a person’s own reps', () => {
    const own = { ...none, targetWeight: 95, targetUnit: 'lb', targetReps: 10, ownTarget: true, plan: PLAN };
    expect(stepAsDone(own)).toBe(own);
    expect(text(own)).toBe('95 lb × 10');
  });

  it('go with a weight of their own, or a number of sets', () => {
    expect(text({ ...none, targetWeight: 95, targetUnit: 'lb', ownTarget: true, plan: PLAN })).toBe('4 sets · 95 lb × 6–8');
    expect(text({ ...none, targetSetCount: 2, ownTarget: true, plan: PLAN })).toBe('2 sets · 6–8 reps');
    const weights = [45, 55].map((targetWeight) => ({ targetWeight, targetReps: null, targetUnit: 'lb' }));
    expect(text({ ...none, ...weights[0], targetSets: weights, ownTarget: true, plan: LADDER })).toBe('45×12, 55×10, 55×8 lb');
  });

  it('are on the step beside it as the routine has it, which a builder reads', () => {
    const step = { ...none, plan: PLAN };
    expect(stepAsDone(step).written).toBe(step);
    expect(withPlan(withPlan(step))).toEqual(withPlan(step));
  });

  it('carry over to an alternative, with the weight they have for it', () => {
    const chosen = { exerciseId: 11, exerciseName: 'Push-up' };
    expect(text({ ...none, plan: PLAN, chosen })).toBe('4 sets · 6–8 reps');
    expect(text({ ...none, plan: PLAN, chosen, alternativeTargets: [{ exerciseId: 11, targetWeight: 10, targetUnit: 'lb' }] })).toBe('4 sets · 10 lb × 6–8');
    expect(text({ ...none, plan: PLAN, chosen, alternativeTargets: [{ exerciseId: 11, targetReps: 20 }] })).toBe('20 reps');
    expect(stepAsDone({ ...none, plan: PLAN, chosen: { ...chosen, trackingType: 'duration' } }).targetReps).toBeNull();
  });

  it('open a set only for somebody who has never done the exercise', () => {
    const target = stepTarget(stepAsDone({ ...none, plan: LADDER }));
    const next = targetForNextSet(target, 1);
    expect(openingTarget(target, next, false)).toMatchObject({ targetWeight: null, targetReps: 10 });
    expect(openingTarget(target, next, true)).toMatchObject({ targetWeight: null, targetReps: null });
    const own = stepTarget({ ...none, targetReps: 5, ownTarget: true, plan: LADDER });
    expect(openingTarget(own, targetForNextSet(own, 1), true)).toMatchObject({ targetReps: 5 });
    expect(openingTarget(target, null, true)).toBeNull();
  });

  it('are beneath a person’s own only where somebody else planned them', () => {
    const own = { targetReps: 6, targetRepsMax: 8, targetSetCount: 4 };
    expect(planBeneath(own, PLAN)).toBeNull();
    expect(planBeneath({ ...own, targetReps: 5 }, PLAN)).toBe(PLAN);
    expect(planBeneath({}, PLAN)).toBe(PLAN);
    expect(planBeneath({}, undefined)).toBeNull();
    const sets = [12, 10, 8].map((targetReps) => ({ targetReps }));
    expect(planBeneath({ targetReps: 12, targetSets: sets, targetSetCount: 3 }, LADDER)).toBeNull();
  });
});
