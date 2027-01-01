import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { easyEnough, liftedElsewhere, nextTarget, offerReason, offerTaken, offerText, rememberedWeights, setRemembers, takeOffer, targetAtLine } from './nextWeights';

// The words leave the year off only within this year, so today is pinned.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00') }));
afterEach(() => vi.useRealTimers());

const step = (over = {}) => ({ id: 31, exerciseId: 1, exerciseName: 'Goblet Squat', targetWeight: null, targetReps: null, targetUnit: null, targetSets: null, ownTarget: true, ...over });
const routine = (over) => ({ id: 5, exercises: [step(over)] });
// Rounds as [weight, reps], null for one skipped.
const line = (rounds, over = {}) => ({
  key: 0,
  stepId: 31,
  exerciseId: 1,
  exerciseName: 'Goblet Squat',
  timed: false,
  rounds: rounds.map((r) => ({ ticked: r != null, saved: false, unit: 'lb', weight: r?.[0] ?? null, reps: r?.[1] ?? null })),
  ...over,
});
const LB = (weight, reps = null) => ({ weight, reps, unit: 'lb' });
const kept = (over, l, options) => rememberedWeights(targetAtLine(routine(over), l), l, options);
const STEP = { weightStep: 2.5, loadType: 'external' };
const easy = (over, l, options = STEP) => easyEnough(targetAtLine(routine(over), l), l, options);

describe('a routine whose reps somebody else planned', () => {
  const plan = { setCount: null, sets: [{ reps: 15, repsMax: 20 }] };
  it('keeps the weights, never the plan’s reps, and offers nothing over the plan', () => {
    const l = line([[25, 15], [25, 15]]);
    expect(kept({ ownTarget: false, plan }, l)).toEqual({ from: { weight: null, reps: null, unit: null }, to: LB(25) });
    expect(easy({ ownTarget: false }, l)).not.toBeNull();
    expect(easy({ ownTarget: false, plan }, l)).toBeNull();
  });
});

describe('the weights kept for next time', () => {
  it('are the ones used, never the reps', () => {
    expect(kept({}, line([[25, 12], [25, 11]]))).toEqual({ from: { weight: null, reps: null, unit: null }, to: LB(25) });
  });

  it('leave the reps planned as they are', () => {
    expect(kept({ targetWeight: 20, targetReps: 10, targetUnit: 'lb' }, line([[25, 12], [25, 7]]))).toEqual({ from: LB(20, 10), to: LB(25, 10) });
  });

  it('are nothing new when they are what was planned, or nobody typed any', () => {
    expect(kept({ targetWeight: 25, targetReps: 10, targetUnit: 'lb' }, line([[25, 12]]))).toBeNull();
    expect(kept({}, line([[null, 12], [null, 10]]))).toBeNull();
    expect(kept({}, line([null, null]))).toBeNull();
    expect(kept({}, line([[0, 12]]))).toBeNull();
  });

  it('are one for each round where they differed', () => {
    const sets = [[20, 12], [25, 10], [25, 8]];
    const each = sets.map(([targetWeight]) => ({ targetWeight, targetReps: null, targetUnit: 'lb' }));
    const { to } = kept({}, line(sets));
    expect(to).toEqual({ ...LB(20), sets: each });
    expect(kept({ targetWeight: 20, targetUnit: 'lb', targetSets: each }, line(sets))).toBeNull();
  });

  it('keep a range of reps, for one weight and for one each round', () => {
    const range = { targetWeight: 20, targetReps: 6, targetRepsMax: 8, targetUnit: 'lb' };
    expect(kept(range, line([[25, 8], [25, 7]])).to).toEqual({ ...LB(25, 6), repsMax: 8 });
    expect(kept(range, line([[25, 8], [30, 7]])).to.sets.map((t) => t.targetRepsMax)).toEqual([8, 8]);
    // Only the top of it in every round is easy.
    expect(easy({ ...range, targetWeight: 50 }, line([[50, 8], [50, 7]]))).toBeNull();
    expect(easy({ ...range, targetWeight: 50 }, line([[50, 8], [50, 8]]))).toEqual({ weight: 52.5, unit: 'lb' });
  });

  it('are not kept from a week of a program with its own targets', () => {
    expect(kept({ targetWeight: 40, targetReps: 8, targetUnit: 'lb', weekTarget: true }, line([[25, 12]]))).toBeNull();
    expect(easy({ targetWeight: 40, targetReps: 8, targetUnit: 'lb', weekTarget: true }, line([[40, 20]]))).toBeNull();
  });

  it('fill in a round skipped or left blank when the others agree, and else leave it as planned', () => {
    expect(kept({}, line([[25, 12], null, [null, 9]])).to).toEqual(LB(25));
    expect(kept({}, line([[20, 12], [25, 12], null])).to.sets.map((t) => t.targetWeight)).toEqual([20, 25, null]);
  });

  it('leave a weight planned for a round that wasn’t done', () => {
    const planned = [20, 25, 30].map((targetWeight, i) => ({ targetWeight, targetReps: 12 - 2 * i, targetUnit: 'lb' }));
    const plan = { targetWeight: 20, targetReps: 12, targetUnit: 'lb', targetSets: planned };
    expect(kept(plan, line([[20, 12], null, null]))).toBeNull();
    expect(kept(plan, line([[22.5, 12], null, [null, 8]])).to.sets.map((t) => t.targetWeight)).toEqual([22.5, 25, 30]);
    // One weight planned for all of them still goes up as one.
    expect(kept({ targetWeight: 20, targetReps: 12, targetUnit: 'lb' }, line([[25, 12], null, null])).to).toEqual(LB(25, 12));
  });

  it('go back to one weight when rounds planned apart were done at one', () => {
    const planned = [20, 25].map((targetWeight) => ({ targetWeight, targetReps: 8, targetUnit: 'lb' }));
    expect(kept({ targetWeight: 20, targetReps: 8, targetUnit: 'lb', targetSets: planned }, line([[25, 8], [25, 8]]))).toEqual({
      from: { ...LB(20, 8), sets: planned },
      to: LB(25, 8),
    });
  });

  it("never take a family routine's shared reps for the person's own", () => {
    expect(kept({ ownTarget: false, targetReps: 10 }, line([[25, 12]]))).toEqual({ from: { weight: null, reps: null, unit: null }, to: LB(25) });
  });

  it("only fill in a blank where a planned weight is the trainer's", () => {
    const planned = { targetWeight: 20, targetReps: 10, targetUnit: 'lb' };
    expect(kept(planned, line([[25, 12]]), { keepPlanned: true })).toBeNull();
    expect(kept({ targetReps: 10 }, line([[25, 12]]), { keepPlanned: true }).to).toEqual(LB(25, 10));
  });

  it('belong to the exercise done there, if it is one they might do again', () => {
    const instead = line([[15, 12]], { exerciseId: 2 });
    expect(targetAtLine(routine(), instead)).toBeNull();
    expect(kept({ targetWeight: 40, targetReps: 10, targetUnit: 'lb', alternatives: [{ exerciseId: 2 }] }, instead)).toEqual({
      from: { weight: null, reps: null, unit: null },
      to: LB(15, 10),
    });
    expect(targetAtLine(routine(), instead, { 31: { exerciseId: 2 } })).not.toBeNull();
    expect(kept({ alternativeTargets: [{ exerciseId: 2, targetWeight: 10, targetReps: 8, targetUnit: 'lb' }] }, instead)).toEqual({ from: LB(10, 8), to: LB(15, 8) });
    expect(targetAtLine({ id: 5, exercises: [] }, line([[25, 12]]))).toBeNull();
  });
});

describe('a little more next time', () => {
  it('comes after 12 or more in every round, with no reps planned', () => {
    expect(easy({}, line([[30, 12], [30, 14]]))).toEqual({ weight: 32.5, unit: 'lb' });
    expect(easy({}, line([[30, 12], [30, 11]]))).toBeNull();
  });

  it('takes 15 where the step up is a big one', () => {
    expect(easy({}, line([[10, 14], [10, 14]]))).toBeNull();
    expect(easy({}, line([[10, 15], [10, 16]]))).toEqual({ weight: 12.5, unit: 'lb' });
  });

  it('comes after the reps they planned, or one more rep where the step is big', () => {
    expect(easy({ targetReps: 8 }, line([[50, 8], [50, 8]]))).toEqual({ weight: 52.5, unit: 'lb' });
    expect(easy({ targetReps: 8 }, line([[50, 8], [50, 7]]))).toBeNull();
    expect(easy({ targetReps: 8 }, line([[10, 9], [10, 8]]))).toEqual({ weight: 10, reps: 9, unit: 'lb' });
  });

  it('needs every round, one weight, known numbers and a weight that is not help', () => {
    expect(easy({}, line([[30, 15], null]))).toBeNull();
    expect(easy({}, line([[30, 15], [35, 15]]))).toBeNull();
    expect(easy({}, line([[30, null], [30, 15]]))).toBeNull();
    expect(easy({}, line([[0, 20], [0, 20]]))).toBeNull();
    expect(easy({}, line([[30, 60]], { timed: true }))).toBeNull();
    expect(easy({}, line([[30, 15]]), { ...STEP, loadType: 'assisted' })).toBeNull();
  });

  it('says what it is', () => {
    expect(offerText({ weight: 32.5, unit: 'lb' })).toBe('32.5 lb next time');
    expect(offerText({ weight: 10, reps: 9, unit: 'lb' })).toBe('9 reps next time');
  });
});

describe('a step up for what they lift outside the routine', () => {
  const now = Date.parse('2026-12-27T18:00:00Z');
  const ago = (days) => new Date(now - days * 86_400_000).toISOString();
  const lift = (weight, reps, over = {}) => ({ weight, reps, unit: 'lb', ...over });
  const workout = (days, ...sets) => ({ startedAt: ago(days), entries: [{ exerciseId: 1, sets }] });
  const offer = (sessions, { l = line([[25, 10], [25, 9]]), over, ...options } = {}) =>
    liftedElsewhere(targetAtLine(routine(over), l), l, { ...STEP, sessions, now, ...options });

  it('is one step, never the weight lifted there, and says which set it goes by', () => {
    expect(offer([workout(2, lift(45, 12), lift(50, 6))])).toEqual({ weight: 27.5, unit: 'lb', saw: { ...lift(45, 12), startedAt: ago(2) } });
    expect(offer([workout(2, lift(20, 12, { unit: 'kg' }))])).toMatchObject({ weight: 27.5, unit: 'lb' });
  });

  it('goes by 12 reps or more, at the weight it offers, in the last four weeks', () => {
    expect(offer([workout(2, lift(45, 11))])).toBeNull();
    expect(offer([workout(2, lift(26, 15))])).toBeNull();
    expect(offer([workout(27, lift(45, 12))])).not.toBeNull();
    expect(offer([workout(28, lift(45, 12))])).toBeNull();
  });

  it('goes by nothing done in a timed routine, a warm-up, or a number nobody knew', () => {
    for (const over of [{ elapsedSeconds: 40 }, { warmup: true }, { repsNotRecorded: true }, { weightNotRecorded: true }]) {
      expect(offer([workout(2, lift(45, 12, over))])).toBeNull();
    }
  });

  it('is not for a weight that was hard enough here, planned reps, or a weight a trainer planned', () => {
    const lifted = [workout(2, lift(45, 12))];
    expect(offer(lifted, { l: line([[25, 10], [25, 7]]) })).toBeNull();
    expect(offer(lifted, { over: { targetReps: 12 } })).toBeNull();
    const planned = { targetWeight: 25, targetUnit: 'lb' };
    expect(offer(lifted, { over: planned })).not.toBeNull();
    expect(offer(lifted, { over: planned, keepPlanned: true })).toBeNull();
    expect(offer(lifted, { loadType: 'assisted' })).toBeNull();
  });

  it('gives its reason, and an easy round needs none', () => {
    const today = new Date().toISOString();
    expect(offerReason({ saw: { ...lift(45, 12), startedAt: today } })).toBe('You did 45 lb × 12 today');
    expect(offerReason({ saw: { ...lift(45, 12), startedAt: '2026-01-05T12:00:00' } })).toBe('You did 45 lb × 12 on Jan 5');
    expect(offerReason({ weight: 32.5, unit: 'lb' })).toBeNull();
  });
});

describe('what a line leaves', () => {
  const done = line([[30, 12], [30, 12]]);
  const offer = { weight: 32.5, unit: 'lb' };

  it('is its weights, or nothing with the switch off', () => {
    expect(nextTarget({}, 7, done, routine()).to).toEqual(LB(30));
    expect(nextTarget(setRemembers({}, 7, false), 7, done, routine())).toBeNull();
  });

  it('is the offer once taken, whatever the switch says, until the numbers it came from change', () => {
    const run = setRemembers(takeOffer({}, 7, done, offer), 7, false);
    expect(nextTarget(run, 7, done, routine())).toEqual({ from: { weight: null, reps: null, unit: null }, to: LB(32.5) });
    const changed = line([[30, 12], [30, 8]]);
    expect(offerTaken(run, 7, changed)).toBeNull();
    expect(nextTarget(run, 7, changed, routine())).toBeNull();
    expect(offerTaken(takeOffer(run, 7, done, null), 7, done)).toBeNull();
  });

  it('is one more rep at the same weight', () => {
    const planned = routine({ targetWeight: 30, targetReps: 12, targetUnit: 'lb' });
    expect(nextTarget(takeOffer({}, 7, done, { weight: 30, reps: 13, unit: 'lb' }), 7, done, planned)).toEqual({ from: LB(30, 12), to: LB(30, 13) });
  });
});
