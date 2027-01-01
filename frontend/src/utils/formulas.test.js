import { describe, expect, it } from 'vitest';
import shared from '../../../shared/record-rules/set-measures-cases.json';
import {
  comparableLb,
  comparableValue,
  computePrefillDraft,
  prefillWithTarget,
  targetIn,
  convertWeight,
  displayWeight,
  distanceMeasure,
  epley,
  setHasNumbers,
  EST_1RM_REP_CAP,
  isBetterRecord,
  outranks,
  ranksOnValue,
  ranksOnWeight,
  speedMeasure,
  activeSeconds,
  toLb,
  weightLb,
} from './formulas';

// The shared cases are the contract with SetMeasuresTest.java -- the same file, run by both suites.
// Compared with toBe against the nearest double to each exact expected value: both sides compute in
// exact arithmetic, so there is no tolerance to hide a rounding disagreement behind. A new RULE case
// belongs in that file, not here, or the server can drift from it.
describe('the shared set-measure rules', () => {
  it('agree on the constants', () => {
    expect(EST_1RM_REP_CAP).toBe(shared.estRepCap);
    expect(toLb(1, 'kg')).toBe(Number(shared.lbPerKg));
  });

  for (const c of shared.epley) {
    it(`epley: ${c.name}`, () => expect(epley(c.weight, c.reps)).toBe(Number(c.expected)));
  }
  for (const c of shared.toLb) {
    it(`toLb: ${c.name}`, () => expect(toLb(c.weight, c.unit)).toBe(Number(c.expected)));
  }
  for (const c of shared.comparableValue) {
    it(`comparableValue: ${c.name}`, () => expect(comparableValue(c.set)).toBe(Number(c.expected)));
  }
  for (const c of shared.weightLb) {
    it(`weightLb: ${c.name}`, () => expect(weightLb(c.set)).toBe(Number(c.expected)));
  }
  for (const c of shared.ranks) {
    it(`ranks: ${c.name}`, () => {
      expect(ranksOnValue(c.set)).toBe(c.expected.onValue);
      expect(ranksOnWeight(c.set)).toBe(c.expected.onWeight);
      expect(activeSeconds(c.set)).toBe(c.expected.activeSeconds);
      expect(setHasNumbers(c.set)).toBe(c.expected.hasNumbers);
    });
  }
  for (const c of shared.outranks) {
    it(`outranks: ${c.name}`, () => {
      expect(outranks(c.set, c.best)).toBe(c.expected);
      if (c.expected) expect(outranks(c.best, c.set)).toBe(false);
    });
  }
  const orNull = (text) => (text == null ? null : Number(text));
  for (const c of shared.distances) {
    it(`distances: ${c.name}`, () => {
      expect(distanceMeasure(c.set)).toBe(orNull(c.expected.distance));
      expect(speedMeasure(c.set)).toBe(orNull(c.expected.speed));
    });
  }
});

describe('epley', () => {
  it('returns the rounded weight itself for 1 rep or fewer', () => {
    expect(epley(135, 1)).toBe(135);
    expect(epley(135.24, 0)).toBe(135.2);
  });

  it('applies the Epley formula for more than 1 rep', () => {
    expect(epley(135, 8)).toBe(171);
    expect(epley(225, 5)).toBe(262.5);
  });

  // ⚠️ The cap is what stops the measure being gamed: Epley is only validated to roughly 10-12
  // reps and climbs without bound past that, so uncapped 135x30 estimates to 270 lb and takes the
  // record off a genuine 225x3. Mirrors EpleyCalculator.EST_1RM_REP_CAP -- if these two drift, the
  // celebration and the PRs board report different numbers for the same set.
  describe('the rep cap', () => {
    it('is 12, matching the backend', () => {
      expect(EST_1RM_REP_CAP).toBe(12);
    });

    it('leaves everything at or below the cap untouched', () => {
      expect(epley(135, 11)).toBe(184.5);
      expect(epley(135, 12)).toBe(189);
    });

    it('scores anything above the cap as if it were exactly 12 reps', () => {
      expect(epley(135, 13)).toBe(189);
      expect(epley(135, 20)).toBe(189);
      expect(epley(135, 30)).toBe(189);
    });

    // The point of capping rather than excluding: the measure stays monotonic, so more reps never
    // LOWERS your score. Excluding high-rep sets would instead create a cliff where 12 counts and
    // 13 vanishes, leaving someone's hardest set off the board.
    it('never decreases as reps increase', () => {
      let previous = 0;
      for (let reps = 1; reps <= 40; reps += 1) {
        const value = epley(135, reps);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
    });
  });
});

describe('toLb', () => {
  it('passes lb through unchanged', () => {
    expect(toLb(100, 'lb')).toBe(100);
  });

  it('converts kg to lb', () => {
    expect(toLb(100, 'kg')).toBeCloseTo(220.462, 2);
  });
});

describe('convertWeight', () => {
  it('is a no-op when units match', () => {
    expect(convertWeight(100, 'lb', 'lb')).toBe(100);
  });

  it('round-trips kg -> lb -> kg to the nearest half unit', () => {
    const lb = convertWeight(100, 'kg', 'lb');
    expect(lb).toBeCloseTo(220.5, 1);
    const backToKg = convertWeight(lb, 'lb', 'kg');
    expect(backToKg).toBeCloseTo(100, 0);
  });
});

// The PRs board and Trends get pounds to one decimal, and showed 41.25 kg as 41.5.
describe('displayWeight', () => {
  const asSent = (kg) => Math.round(toLb(kg, 'kg') * 10) / 10;

  it('gives a kilo household back the weight it logged, to the quarter and the tenth', () => {
    for (let tenths = 5; tenths <= 5000; tenths += 1) expect(displayWeight(asSent(tenths / 10), 'kg')).toBe(tenths / 10);
    for (let quarters = 1; quarters <= 2000; quarters += 1) expect(displayWeight(asSent(quarters / 4), 'kg')).toBe(quarters / 4);
  });

  it("agrees with the Log screen's own estimate", () => {
    expect(epley(100, 5)).toBe(116.7);
    expect(displayWeight(asSent(epley(100, 5)), 'kg')).toBe(116.7);
  });

  it('reads a pound lift in kilos, and a kilo lift in pounds, to one decimal', () => {
    expect(displayWeight(225, 'kg')).toBe(102.1);
    expect(displayWeight(111.33331, 'lb')).toBe(111.3);
  });
});

describe('computePrefillDraft', () => {
  const set = (weight, reps, unit = 'lb') => ({ weight, reps, unit });

  it('leaves the weight blank when there is no history at all', () => {
    // null, not 0: the app has nothing to go on, and "no history" is a different claim from
    // "you are lifting zero". ExerciseDetail renders it as an em dash and logs it as 0.
    expect(computePrefillDraft(null, [], 'lb')).toMatchObject({ weight: null, reps: 8 });
  });

  it('leaves the weight blank when the prior session has zero sets', () => {
    expect(computePrefillDraft({ sets: [] }, [], 'lb')).toMatchObject({ weight: null, reps: 8 });
  });

  it('carries today\'s last set forward when there is no prior session', () => {
    // The first-ever workout on an exercise. Without this the draft snapped back to blank
    // before every single set of it, which is worse than the old 45 lb default was.
    expect(computePrefillDraft(null, [set(135, 8)], 'lb')).toMatchObject({ weight: 135, reps: 8 });
    expect(computePrefillDraft(null, [set(135, 8), set(155, 5)], 'lb')).toMatchObject({ weight: 155, reps: 5 });
  });

  it('converts a carried-forward set into today\'s default unit when they differ', () => {
    const draft = computePrefillDraft(null, [set(100, 5, 'kg')], 'lb');
    expect(draft.weight).toBeCloseTo(220.5, 1);
    expect(draft.reps).toBe(5);
  });

  it('picks the same set-index from last session, not just the last set overall', () => {
    const lastSession = { sets: [set(135, 8), set(145, 6), set(155, 4)] };
    // Zero sets logged today so far -> same as last time's set #1 (index 0).
    expect(computePrefillDraft(lastSession, [], 'lb')).toMatchObject({ weight: 135, reps: 8 });
    // One set already logged today -> pick up at last time's set #2 (index 1).
    expect(computePrefillDraft(lastSession, [set(135, 8)], 'lb')).toMatchObject({ weight: 145, reps: 6 });
  });

  it('prefers the prior session over today\'s sets', () => {
    // The carry-forward is the no-prior-session fallback only -- it must never override the
    // set-index walk, which is the more informative answer whenever it's available.
    const lastSession = { sets: [set(135, 8), set(145, 6)] };
    expect(computePrefillDraft(lastSession, [set(95, 12)], 'lb')).toMatchObject({ weight: 145, reps: 6 });
  });

  it('clamps to the last available set once today goes further than last time did', () => {
    const lastSession = { sets: [set(135, 8)] };
    const today = [set(135, 8), set(135, 8), set(135, 8), set(135, 8), set(135, 8)];
    expect(computePrefillDraft(lastSession, today, 'lb')).toMatchObject({ weight: 135, reps: 8 });
  });

  it('converts the prior set into today\'s default unit when they differ', () => {
    const lastSession = { sets: [set(100, 5, 'kg')] };
    const draft = computePrefillDraft(lastSession, [], 'lb');
    expect(draft.weight).toBeCloseTo(220.5, 1);
    expect(draft.reps).toBe(5);
  });
});

// A timed routine can save a set nobody gave a weight or reps: its 0 means "unknown". Log set opened
// ready to save "BW × 0" (Duet, 2026-12-25).
describe('computePrefillDraft over sets saved without numbers', () => {
  const unknown = { weight: 0, reps: 0, unit: 'lb', weightNotRecorded: true, repsNotRecorded: true };
  const known = { weight: 135, reps: 8, unit: 'lb' };

  it('opens blank with 8 reps when nothing was ever recorded', () => {
    expect(computePrefillDraft({ sets: [unknown] }, [], 'lb')).toMatchObject({ weight: null, reps: 8 });
  });

  it('takes the nearest set of that workout that has the number', () => {
    expect(computePrefillDraft({ sets: [unknown, known] }, [], 'lb')).toMatchObject({ weight: 135, reps: 8 });
    expect(computePrefillDraft({ sets: [known, unknown] }, [known], 'lb')).toMatchObject({ weight: 135, reps: 8 });
  });

  it('looks each number up on its own', () => {
    const repsOnly = { weight: 0, reps: 12, unit: 'lb', weightNotRecorded: true };
    expect(computePrefillDraft({ sets: [repsOnly, known] }, [], 'lb')).toMatchObject({ weight: 135, reps: 12 });
  });

  it("then today's sets, then the last ones recorded in any workout", () => {
    const earlier = { weighed: { weight: 95, reps: 5, unit: 'lb' }, counted: { weight: 0, reps: 6, unit: 'lb' } };
    expect(computePrefillDraft({ sets: [unknown] }, [known], 'lb', earlier)).toMatchObject({ weight: 135, reps: 8 });
    expect(computePrefillDraft({ sets: [unknown] }, [], 'lb', earlier)).toMatchObject({ weight: 95, reps: 6 });
  });

  it('keeps a real 0: a bodyweight set, and a hold with no added weight on record', () => {
    expect(computePrefillDraft({ sets: [{ weight: 0, reps: 12, unit: 'lb' }] }, [], 'lb')).toMatchObject({ weight: 0, reps: 12 });
    const hold = { weight: 0, reps: 0, durationSeconds: 40, unit: 'lb', weightNotRecorded: true };
    expect(computePrefillDraft({ sets: [hold] }, [], 'lb')).toMatchObject({ weight: 0, durationSeconds: 40 });
  });

  it('counts a set as having numbers when any one of them is known', () => {
    expect(setHasNumbers(unknown)).toBe(false);
    expect(setHasNumbers({ ...unknown, repsNotRecorded: false })).toBe(true);
    expect(setHasNumbers({ ...unknown, durationSeconds: 30 })).toBe(true);
    expect(setHasNumbers(null)).toBe(false);
  });
});

describe('comparableLb', () => {
  it('uses the Epley-based estimate when weight is nonzero', () => {
    expect(comparableLb(135, 8, 'lb')).toBe(toLb(epley(135, 8), 'lb'));
  });

  it('falls back to rep count when weight is zero', () => {
    expect(comparableLb(0, 8, 'lb')).toBe(8);
    expect(comparableLb(0, 12, 'kg')).toBe(12);
  });
});

// StatsService#isBetter, the one rule naming and detecting a record (Nate, Dec 20, 2026).
describe('isBetterRecord', () => {
  it('is higher, or equal with the heavier load; never an exact tie', () => {
    expect(isBetterRecord(127, 90, 126, 100)).toBe(true);
    expect(isBetterRecord(126, 100, 126, 95)).toBe(true);
    expect(isBetterRecord(126, 95, 126, 100)).toBe(false);
    expect(isBetterRecord(126, 100, 126, 100)).toBe(false);
    expect(isBetterRecord(125, 200, 126, 100)).toBe(false);
  });
});

describe('prefillWithTarget', () => {
  const usual = { weight: 50, reps: 10, durationSeconds: 30 };

  it('starts at the target, and takes each half the target leaves blank from last time', () => {
    expect(prefillWithTarget(usual, { targetWeight: 55, targetReps: 8, targetUnit: 'lb' }, 'lb')).toMatchObject({ weight: 55, reps: 8 });
    expect(prefillWithTarget(usual, { targetWeight: null, targetReps: 12, targetUnit: null }, 'lb')).toMatchObject({ weight: 50, reps: 12 });
    expect(prefillWithTarget(usual, { targetWeight: 0, targetReps: null, targetUnit: 'lb' }, 'lb')).toMatchObject({ weight: 0, reps: 10 });
  });

  it('keeps the distance of a run whose target is a number of sets', () => {
    const run = { ...usual, distance: 3.1, distanceUnit: 'mi' };
    expect(prefillWithTarget(run, { targetWeight: null, targetReps: null, targetUnit: null }, 'lb')).toEqual(run);
  });

  it('is what it always was with no target', () => {
    expect(prefillWithTarget(usual, null, 'lb')).toBe(usual);
    expect(prefillWithTarget(null, null, 'lb')).toBeNull();
  });

  it('shows the target before last time is known, and leaves blank what is not', () => {
    expect(prefillWithTarget(null, { targetWeight: null, targetReps: 12, targetUnit: null }, 'lb')).toEqual({ weight: null, reps: 12, durationSeconds: null });
  });

  it('converts a target written in the other unit', () => {
    expect(prefillWithTarget(usual, { targetWeight: 20, targetReps: 8, targetUnit: 'kg' }, 'lb').weight).toBe(44);
  });
});

// 2.7's end user test, TMR-F7: a plan half done since the change to kilos read "9 × 12, 11.5 × 10, 30 × 8 kg".
describe('targetIn', () => {
  const t = (targetWeight, targetUnit) => ({ targetWeight, targetUnit, targetReps: 8 });
  it('reads every weight of a target in one unit, and changes nothing that is in it already', () => {
    const step = { id: 3, ...t(9, 'kg'), targetSets: [t(9, 'kg'), t(11.5, 'kg'), t(30, 'lb')] };
    expect(targetIn(step, 'kg')).toEqual({ id: 3, ...t(9, 'kg'), targetSets: [t(9, 'kg'), t(11.5, 'kg'), t(13.5, 'kg')] });
    expect(targetIn(t(240, 'lb'), 'kg')).toEqual(t(109, 'kg'));
    const own = t(30, 'lb');
    expect(targetIn(own, 'lb')).toBe(own);
    expect(targetIn(own, undefined)).toBe(own);
    expect(targetIn({ targetWeight: null, targetUnit: null, targetReps: 8 }, 'kg')).toEqual({ targetWeight: null, targetUnit: null, targetReps: 8 });
  });
});
