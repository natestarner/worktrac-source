import { describe, expect, it } from 'vitest';
import { isHeaviestStep, suggestTarget, suggestionGain, suggestionLabel } from './suggestedTarget';

const NOW = new Date('2026-12-27T12:00:00Z').getTime();
const set = (weight, reps, extra) => ({ weight, reps, unit: 'lb', ...extra });
const times = (n, one) => Array.from({ length: n }, () => one);
const last = (sets, startedAt = '2026-12-24T12:00:00Z') => ({ startedAt, sets });
const target = (targetWeight, targetReps, count = 3, extra) => ({
  count, differ: false, sets: [{ targetWeight, targetReps, targetUnit: 'lb' }], ...extra,
});
const suggest = (options) =>
  suggestTarget({ target: target(160, 10), lastSession: last(times(3, set(160, 10))), weightStep: 2.5, unit: 'lb', loadType: 'external', now: NOW, ...options });

describe('suggestTarget', () => {
  it('offers one step more after every planned set was done', () => {
    const offer = suggest();
    expect(offer).toEqual({ from: { weight: 160, reps: 10, unit: 'lb' }, to: { weight: 162.5, reps: 10, unit: 'lb' }, hit: { sets: 3, reps: 10 } });
    expect(suggestionLabel(offer)).toBe('Try 162.5 lb');
    expect(suggestionGain(offer)).toBe('+2.5');
  });

  it("goes by the person's own step", () => {
    expect(suggest({ weightStep: 5 }).to.weight).toBe(165);
  });

  it('offers one more rep where a step is more than a tenth of the weight', () => {
    const light = { target: target(20, 10), lastSession: last(times(3, set(20, 10))) };
    const offer = suggest(light);
    expect(offer.to).toEqual({ weight: 20, reps: 11, unit: 'lb' });
    expect(suggestionLabel(offer)).toBe('Try 11 reps');
    expect(suggestionGain(offer)).toBe('+1 rep');
    // Exactly a tenth is not too big.
    expect(suggest({ target: target(25, 10), lastSession: last(times(3, set(25, 10))) }).to.weight).toBe(27.5);
  });

  it.each([
    ['one set short', [set(160, 10), set(160, 10)]],
    ['one set with fewer reps', [set(160, 10), set(160, 10), set(160, 9)]],
    ['one set lighter', [set(160, 10), set(160, 10), set(155, 10)]],
    ['a warm-up in place of a set', [set(160, 10, { warmup: true }), set(160, 10), set(160, 10)]],
    ['a set whose reps nobody knows', [set(160, 10), set(160, 10), set(160, 0, { repsNotRecorded: true })]],
    ['nothing logged', []],
  ])('says nothing after %s', (_name, sets) => {
    expect(suggest({ lastSession: last(sets) })).toBeNull();
  });

  // Nate, 2026-12-28: a shared plan's sets and reps are the Target. The plan says what comes next, not Huddle.
  it('never raises a plan’s reps', () => {
    expect(suggest({ target: target(160, 10, 3, { plan: true }) })).toBeNull();
  });

  it('takes no notice of warm-ups and lighter extra sets', () => {
    expect(suggest({ lastSession: last([set(95, 10, { warmup: true }), ...times(3, set(160, 10)), set(120, 15)]) }).to.weight).toBe(162.5);
  });

  it('starts from what they did, when that was more than the target', () => {
    const offer = suggest({ lastSession: last([set(170, 10), set(165, 10), set(165, 12)]) });
    expect(offer.to).toEqual({ weight: 167.5, reps: 10, unit: 'lb' });
    expect(suggestionGain(offer)).toBe('+7.5');
    const reps = suggest({ target: target(20, 10), lastSession: last(times(3, set(20, 12))) });
    expect(reps.to.reps).toBe(13);
    expect(suggestionGain(reps)).toBe('+3 reps');
  });

  it('says nothing after a long break, or with no last time', () => {
    expect(suggest({ lastSession: last(times(3, set(160, 10)), '2026-11-28T12:00:00Z') })).toBeNull();
    expect(suggest({ lastSession: last(times(3, set(160, 10)), '2026-12-01T12:00:00Z') })).not.toBeNull();
    expect(suggest({ lastSession: null })).toBeNull();
  });

  it('needs a target of a weight and reps, the same for every set', () => {
    expect(suggest({ target: null })).toBeNull();
    expect(suggest({ target: target(null, 10) })).toBeNull();
    expect(suggest({ target: target(0, 10) })).toBeNull();
    expect(suggest({ target: target(160, null) })).toBeNull();
    expect(suggest({ target: { ...target(160, 10), differ: true } })).toBeNull();
  });

  it('counts every set they did where no number of sets is planned', () => {
    const open = target(160, 10, null);
    expect(suggest({ target: open, lastSession: last(times(2, set(160, 10))) }).hit).toEqual({ sets: 2, reps: 10 });
    expect(suggest({ target: open, lastSession: last([set(160, 10), set(160, 8)]) })).toBeNull();
  });

  it('never offers more help on an assisted machine', () => {
    expect(suggest({ loadType: 'assisted' })).toBeNull();
  });

  it("answers in the household's unit, and reads a set logged in the other one as they saw it", () => {
    // 100 lb opens as 45.5 kg, which is a hair over: what they lifted is where the next step starts.
    const offer = suggest({ target: target(100, 5), lastSession: last(times(3, set(45.5, 5, { unit: 'kg' }))), unit: 'kg' });
    expect(offer.to).toEqual({ weight: 48, reps: 5, unit: 'kg' });
    expect(suggestionGain(offer)).toBe('+2.5');
  });

  it('stops at the most a box takes', () => {
    expect(suggest({ target: target(9999, 10), lastSession: last(times(3, set(9999, 10))) })).toBeNull();
  });
});

// Last time's sets don't say which step they were logged at.
describe('isHeaviestStep', () => {
  const step = (exerciseId, targetWeight, extra) => ({ exerciseId, exerciseName: `Lift ${exerciseId}`, targetWeight, targetReps: 8, targetUnit: 'lb', ...extra });
  const at = (index, ...exercises) => isHeaviestStep({ exercises }, index, exercises[index]);

  it('is every step whose lift the routine has once', () => {
    expect(at(0, step(1, 100), step(2, 135))).toBe(true);
    expect(at(1, step(1, 100), step(2, 135))).toBe(true);
  });

  it('is the heavier of two with the same lift, and never the lighter', () => {
    expect(at(0, step(1, 135), step(1, 95))).toBe(true);
    expect(at(1, step(1, 135), step(1, 95))).toBe(false);
    // 60 kg is 132 lb.
    expect(at(1, step(1, 135), step(1, 60, { targetUnit: 'kg' }))).toBe(false);
    expect(at(1, step(1, 130), step(1, 60, { targetUnit: 'kg' }))).toBe(true);
  });

  it('is neither when they weigh the same, or the other one has no weight', () => {
    expect(at(0, step(1, 135), step(1, 135))).toBe(false);
    expect(at(1, step(1, 135), step(1, 135))).toBe(false);
    expect(at(0, step(1, 135), step(1, null))).toBe(false);
  });

  it("goes by the heaviest of another step's sets", () => {
    const sets = [95, 140].map((targetWeight) => ({ targetWeight, targetReps: 8, targetUnit: 'lb' }));
    expect(at(0, step(1, 135), step(1, 95, { targetSetCount: 2, targetSets: sets }))).toBe(false);
    expect(at(0, step(1, 145), step(1, 95, { targetSetCount: 2, targetSets: sets }))).toBe(true);
  });

  it('counts a step where the lift is another choice', () => {
    const choice = { alternatives: [{ exerciseId: 1, exerciseName: 'Lift 1' }] };
    const theirs = (targetWeight) => ({ ...choice, alternativeTargets: [{ exerciseId: 1, targetWeight, targetReps: 8, targetUnit: 'lb' }] });
    expect(at(0, step(1, 100), step(2, 50, choice))).toBe(false);
    expect(at(0, step(1, 100), step(2, 50, theirs(80)))).toBe(true);
    expect(at(0, step(1, 100), step(2, 50, theirs(120)))).toBe(false);
  });
});
