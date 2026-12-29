import { describe, expect, it } from 'vitest';
import { beatsPrior, isCertainFirstEver, isFirstEver, setPrTypes, startingMarkText, summaryConfirmsNeverLogged } from './prDetection';

// The four shapes a set can take in this app. Every assertion below is driven across them rather
// than hand-picked per case: the bugs this module can have are COMBINATIONS (a hold that is also
// weighted, a bodyweight lift transitioning to loaded), and a per-case test set misses exactly
// those.
const LOADED = { weight: 135, reps: 8, durationSeconds: null, unit: 'lb' };
const BODYWEIGHT = { weight: 0, reps: 10, durationSeconds: null, unit: 'lb' };
const HOLD = { weight: 0, reps: 0, durationSeconds: 60, unit: 'lb' };
const WEIGHTED_HOLD = { weight: 25, reps: 0, durationSeconds: 60, unit: 'lb' };

// A prior best that nothing can beat, used to prove a measure is OFF rather than merely unbeaten.
const UNBEATABLE = { best: { weight: 1e9, reps: 1, unit: 'lb' }, bodyweightReps: 1e9, heaviestLb: 1e9 };
const NOTHING = { best: null, heaviestLb: null };
// A best set of so many estimated pounds.
const est = (lb) => ({ weight: lb, reps: 1, unit: 'lb' });

describe('setPrTypes', () => {
  describe('a first-ever set reports every measure it can actually take', () => {
    it('a loaded lift takes both set records', () => {
      expect(setPrTypes(LOADED, NOTHING)).toEqual(['heaviest', 'est1rm']);
    });

    // ⚠️ Not "top weight" -- a bodyweight set weighs 0, and 0 is not a record. Without the
    // `value > 0` rule every pull-up would claim a top-weight PR forever.
    it('a bodyweight lift takes est. 1RM only, never top weight', () => {
      expect(setPrTypes(BODYWEIGHT, NOTHING)).toEqual(['est1rm']);
    });

    it('an unloaded hold takes est. 1RM only (which is its duration)', () => {
      expect(setPrTypes(HOLD, NOTHING)).toEqual(['est1rm']);
    });

    // A weighted hold is the combination case: reps are 0 so volume is meaningless, but the load
    // is real, so top weight IS available. This is the shape that produced the "every hold is
    // captioned Bodyweight" bug one layer up.
    it('a weighted hold takes both, because the load is real even though reps are 0', () => {
      expect(setPrTypes(WEIGHTED_HOLD, NOTHING)).toEqual(['heaviest', 'est1rm']);
    });
  });

  describe('strict > , never >=', () => {
    it('reports nothing when the set exactly ties the prior best', () => {
      const tie = { best: LOADED, heaviestLb: 135 };
      expect(setPrTypes(LOADED, tie)).toEqual([]);
    });

    it('reports nothing when the prior best is higher', () => {
      expect(setPrTypes(LOADED, UNBEATABLE)).toEqual([]);
      expect(setPrTypes(BODYWEIGHT, UNBEATABLE)).toEqual([]);
      expect(setPrTypes(HOLD, UNBEATABLE)).toEqual([]);
      expect(setPrTypes(WEIGHTED_HOLD, UNBEATABLE)).toEqual([]);
    });

    it('reports only the measure that was actually beaten', () => {
      // Heavier bar, but fewer reps, so the Epley estimate does not move: 185x1 = 185 est. 1RM
      // against a prior 200. Top weight falls; est. 1RM does not. This is the whole reason the
      // two are separate records.
      const heavySingle = { weight: 185, reps: 1, durationSeconds: null, unit: 'lb' };
      expect(setPrTypes(heavySingle, { best: est(200), heaviestLb: 135 })).toEqual(['heaviest']);
      // And the mirror: more reps at a lighter load moves the estimate but not the bar.
      expect(setPrTypes(LOADED, { best: est(100), heaviestLb: 225 })).toEqual(['est1rm']);
    });
  });

  describe('the bodyweight-to-loaded transition', () => {
    // The one direction that must fire. Putting the first 10 lb on a pull-up you have only ever
    // done unloaded IS a top-weight record, and it is exactly the moment worth marking.
    it('fires top weight the first time load is added to a bodyweight exercise', () => {
      const loadedPullUp = { weight: 10, reps: 5, durationSeconds: null, unit: 'lb' };
      expect(setPrTypes(loadedPullUp, { best: { ...BODYWEIGHT, reps: 12 }, heaviestLb: 0 })).toContain('heaviest');
    });

    // And the one that must not: another unloaded rep is not a top-weight record.
    it('never fires top weight while the exercise stays bodyweight', () => {
      expect(setPrTypes(BODYWEIGHT, { best: { ...BODYWEIGHT, reps: 5 }, heaviestLb: 0 })).toEqual(['est1rm']);
    });
  });

  // Nate, Dec 26, 2026: a set with weight on it leads, and most reps at bodyweight is a record of its own.
  describe('an exercise done with and without weight', () => {
    const reps = (n) => ({ ...BODYWEIGHT, reps: n });
    const weighted = (weight, n) => ({ weight, reps: n, durationSeconds: null, unit: 'lb' });

    it('gives the first weighted set the est. 1RM record, however many reps were done without', () => {
      expect(setPrTypes(weighted(25, 8), { best: reps(35), bodyweightReps: 35, heaviestLb: 0 })).toEqual(['heaviest', 'est1rm']);
    });

    it('holds a bodyweight set to the most reps at bodyweight, not to the weighted best', () => {
      const priors = { best: weighted(100, 5), bodyweightReps: 12, heaviestLb: 100 };
      expect(setPrTypes(reps(13), priors)).toEqual(['est1rm']);
      expect(setPrTypes(reps(12), priors)).toEqual([]);
    });

    it('takes the first bodyweight set after weighted ones as a starting mark, so a warm-up is no record', () => {
      expect(setPrTypes(reps(40), { best: weighted(25, 8), bodyweightReps: null, heaviestLb: 25 })).toEqual([]);
    });

    it('holds a weighted set to the weighted best alone', () => {
      const priors = { best: weighted(25, 8), bodyweightReps: 35, heaviestLb: 25 };
      expect(setPrTypes(weighted(25, 9), priors)).toEqual(['est1rm']);
      expect(setPrTypes(weighted(25, 7), priors)).toEqual([]);
    });
  });

  describe('a failed set is not a record', () => {
    it('reports nothing for 0 reps at 0 weight', () => {
      expect(setPrTypes({ weight: 0, reps: 0, durationSeconds: null, unit: 'lb' }, NOTHING)).toEqual([]);
    });
  });

  it('ranks across units, so a kg set is comparable to an lb best', () => {
    const kg = { weight: 100, reps: 1, durationSeconds: null, unit: 'kg' };
    // 100 kg is 220.5 lb, so it beats a 200 lb bar and loses to a 225 lb one.
    expect(setPrTypes(kg, { best: est(1e9), heaviestLb: 200 })).toContain('heaviest');
    expect(setPrTypes(kg, { best: est(1e9), heaviestLb: 225 })).not.toContain('heaviest');
  });

  it('returns types in a fixed precedence order, whichever way they are beaten', () => {
    expect(setPrTypes(LOADED, NOTHING)).toEqual(['heaviest', 'est1rm']);
  });

  // Duet, 2026-12-25: a missed attempt at 1,000 lb got "New PR!" for top weight and est. 1RM.
  it('gives a failed lift nothing, however heavy', () => {
    expect(setPrTypes({ weight: 1000, reps: 0, unit: 'lb' }, { best: est(200), heaviestLb: 185 })).toEqual([]);
    expect(setPrTypes({ weight: 1000, reps: 0, unit: 'lb' }, {})).toEqual([]);
  });

  it('tolerates a missing set', () => {
    expect(setPrTypes(null, NOTHING)).toEqual([]);
  });
});

describe('isFirstEver', () => {
  it('is true only when there is no best set at all', () => {
    expect(isFirstEver(NOTHING)).toBe(true);
    expect(isFirstEver(undefined)).toBe(true);
    expect(isFirstEver({ best: { ...BODYWEIGHT, reps: 0 }, heaviestLb: null })).toBe(false);
    expect(isFirstEver({ best: LOADED, heaviestLb: 135 })).toBe(false);
  });
});

// ## The quiet "First <exercise>" card -- only when the app is CERTAIN
//
// Nate's rule: never miss a celebration for an actual PR. A first-ever set gets the quiet card, but
// "nothing found" is not proof of "never logged": a Free household's device holds 90 days of
// History, and offline the server summary (which reads FULL history) is not there. So the quiet card
// needs a summary the server answered this visit; anything less falls back to the full "New PR!".
const NO_HISTORY = { lastSession: null, best: null, heaviestWeightLb: null, bestSessionVolume: null };
const SERVER_FRESH = { status: 'success', fetchStatus: 'idle', data: NO_HISTORY };

describe('summaryConfirmsNeverLogged', () => {
  it('is true for a settled server answer that holds no best', () => {
    expect(summaryConfirmsNeverLogged(SERVER_FRESH)).toBe(true);
  });

  // The Free case. History older than 90 days is hidden from the device but NOT from the summary,
  // which is computed over everything -- so a deadlift logged five months ago still shows up here.
  it('is false when the server knows of a best the device cannot see (Free, older than 90 days)', () => {
    const old = { ...NO_HISTORY, best: { weight: 225, reps: 5, est1rm: 262.5, unit: 'lb' }, heaviestWeightLb: 225 };
    expect(summaryConfirmsNeverLogged({ ...SERVER_FRESH, data: old })).toBe(false);
  });

  it('is false when only a top weight is known', () => {
    expect(summaryConfirmsNeverLogged({ ...SERVER_FRESH, data: { ...NO_HISTORY, heaviestWeightLb: 95 } })).toBe(false);
  });

  // Hard offline and the user pin pause the fetch; the cached answer may be from any earlier day.
  it('is false offline (fetch paused), even with a cached "never logged"', () => {
    expect(summaryConfirmsNeverLogged({ ...SERVER_FRESH, fetchStatus: 'paused' })).toBe(false);
  });

  // Lie-fi, cold start past the abort, DB down: the fetch errored, keeping whatever was cached.
  it('is false when the fetch failed', () => {
    expect(summaryConfirmsNeverLogged({ ...SERVER_FRESH, status: 'error' })).toBe(false);
  });

  // A restored cache paints instantly and revalidates; until that lands it is unconfirmed.
  it('is false while a revalidation is still in flight', () => {
    expect(summaryConfirmsNeverLogged({ ...SERVER_FRESH, fetchStatus: 'fetching' })).toBe(false);
  });

  it('is false before any answer', () => {
    expect(summaryConfirmsNeverLogged({ status: 'pending', fetchStatus: 'fetching', data: undefined })).toBe(false);
    expect(summaryConfirmsNeverLogged(undefined)).toBe(false);
  });
});

describe('isCertainFirstEver', () => {
  it('is the first set of an exercise the server confirms was never logged', () => {
    expect(isCertainFirstEver(NOTHING, true)).toBe(true);
  });

  // Not certain -> the full "New PR!", exactly as before this card existed.
  it('is false when the server could not confirm it (offline, lie-fi, Free with hidden history)', () => {
    expect(isCertainFirstEver(NOTHING, false)).toBe(false);
  });

  // Option (c): only the first set ever is quiet. Set 2 of the same first workout has set 1 folded
  // into its prior bests (mergeBestWithLocalSets) -- so a heavier set 2 is a real "New PR!".
  it('is false for every later set, including later sets of the same first workout', () => {
    expect(isCertainFirstEver({ best: LOADED, heaviestLb: 135 }, true)).toBe(false);
  });

  // A bodyweight or hold prior has no top weight -- the best set alone must still count.
  it('is false once anything at all has a prior, on either measure', () => {
    expect(isCertainFirstEver({ best: BODYWEIGHT, heaviestLb: null }, true)).toBe(false);
    expect(isCertainFirstEver({ best: null, heaviestLb: 95 }, true)).toBe(false);
  });
});

describe('startingMarkText', () => {
  it('writes each kind of set the way a person would say it', () => {
    expect(startingMarkText(LOADED)).toBe('135 lb × 8');
    expect(startingMarkText(BODYWEIGHT)).toBe('10 reps');
    expect(startingMarkText({ ...BODYWEIGHT, reps: 1 })).toBe('1 rep');
    expect(startingMarkText(HOLD)).toBe('1:00');
    expect(startingMarkText(WEIGHTED_HOLD)).toBe('25 lb × 1:00');
  });
});

// One PR rule (Nate, Dec 20, 2026), shared with historyPrFlags.js: equal est. 1RM at a heavier load
// is celebrated; top weight stays strictly heavier (an equal weight for more reps is not).
describe('setPrTypes: ties', () => {
  const tie = { weight: 100, reps: 8, unit: 'lb' };
  const best = { best: { weight: 95, reps: 10, unit: 'lb' }, heaviestLb: 100 };

  it('celebrates an est. 1RM tie at a heavier load', () => {
    expect(setPrTypes(tie, best)).toEqual(['est1rm']);
  });

  it('does not celebrate the lighter side of a tie', () => {
    const lighter = { weight: 95, reps: 10, unit: 'lb' };
    const prior = { best: tie, heaviestLb: 100 };
    expect(setPrTypes(lighter, prior)).toEqual([]);
  });
});

describe('beatsPrior', () => {
  it('beats a missing prior, and top weight only when strictly heavier', () => {
    expect(beatsPrior('heaviest', 100, { weight: 100, reps: 3, unit: 'lb' }, {})).toBe(true);
    expect(beatsPrior('heaviest', 100, { weight: 100, reps: 12, unit: 'lb' }, { heaviest: 100 })).toBe(false);
  });
});
