import { describe, expect, it } from 'vitest';
import {
  deriveExerciseSummaryFromHistory,
  effectiveBodyweightReps,
  historyWithSavedSets,
  lastKnownNumbers,
  mergeBestVolumeSessionWithHistory,
  mergeBestWithHistory,
  mergeBestWithLocalSets,
  mergeLastSessionWithHistory,
  mergePriorWithHistory,
  startingSession,
  startingSets,
} from './exerciseSummaryFromHistory';
import { comparableLb } from './formulas';

const SQUAT = 1;
const BENCH = 2;

function session(id, startedAt, entries) {
  return { id, startedAt, entries };
}

function entry(exerciseId, sets, note = null) {
  return { exerciseId, exerciseName: 'x', sets, note };
}

describe('effectiveBodyweightReps', () => {
  const reps = (n) => ({ weight: 0, reps: n, unit: 'lb' });

  it('takes the most of the summary, history and the sets on screen', () => {
    expect(effectiveBodyweightReps({ best: null, bodyweightReps: 12 }, { bodyweightReps: 14 }, [reps(9)])).toBe(14);
    expect(effectiveBodyweightReps({ best: null, bodyweightReps: 12 }, { bodyweightReps: 11 }, [reps(15), { weight: 25, reps: 20, unit: 'lb' }])).toBe(15);
    expect(effectiveBodyweightReps({ best: { weight: 25, reps: 8, unit: 'lb' }, bodyweightReps: null }, null, [])).toBeNull();
    expect(effectiveBodyweightReps(undefined, undefined, undefined)).toBeNull();
  });

  // Free's History is 90 days, so without the server's number an older best can't be ruled out.
  it('holds a summary saved before it carried the number to its best set, which no bodyweight set was above', () => {
    expect(effectiveBodyweightReps({ best: { weight: 25, reps: 8, unit: 'lb' } }, { bodyweightReps: 10 }, [])).toBe(32);
    expect(effectiveBodyweightReps({ best: reps(20) }, { bodyweightReps: 10 }, [])).toBe(20);
  });
});

describe('deriveExerciseSummaryFromHistory', () => {
  // null rather than 0 on every measure: prDetection reads null as "no prior best on this
  // measure" and 0 as a genuine record of zero, and those are different answers for a bodyweight
  // lift -- a 0 would make the first weighted set look like it beat something.
  const EMPTY = {
    lastSession: null,
    best: null,
    bodyweightReps: null,
    heaviestWeightLb: null,
    bestSessionVolume: null,
    volumeKind: null,
    bestVolumeSession: null,
    longestDistance: null,
    bestPace: null,
  };

  it('returns null lastSession/best when there is no history at all', () => {
    expect(deriveExerciseSummaryFromHistory([], SQUAT, null)).toEqual(EMPTY);
    expect(deriveExerciseSummaryFromHistory(undefined, SQUAT, null)).toEqual(EMPTY);
  });

  it('returns null lastSession/best when the exercise was never logged', () => {
    const history = [session(1, '2026-07-20T00:00:00Z', [entry(BENCH, [{ weight: 100, reps: 5, unit: 'lb' }])])];
    expect(deriveExerciseSummaryFromHistory(history, SQUAT, null)).toEqual(EMPTY);
  });

  // Editing an old workout, "Last time" showed one done since (Claude's regression, 2026-12-26).
  it('stops at the past workout on screen, while the records stay all-time', () => {
    const history = [
      session(3, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 185, reps: 5, unit: 'lb' }])]),
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 125, reps: 5, unit: 'lb' }])]),
      session(1, '2026-07-13T00:00:00Z', [entry(SQUAT, [{ weight: 115, reps: 5, unit: 'lb' }])]),
    ];
    const at = (id, startedAt) => deriveExerciseSummaryFromHistory(history, SQUAT, id, null, startedAt);

    expect(at(2, '2026-07-20T00:00:00Z').lastSession.sessionId).toBe(1);
    expect(at(1, '2026-07-13T00:00:00Z').lastSession).toBeNull();
    expect(at(2, '2026-07-20T00:00:00Z').best.weight).toBe(185);
    expect(lastKnownNumbers(history, SQUAT, 2, '2026-07-20T00:00:00Z').weighed.weight).toBe(115);
    expect(lastKnownNumbers(history, SQUAT, 2).weighed.weight).toBe(185);
  });

  it('picks the first (most-recent) session containing the exercise, since history is ordered most-recent-first', () => {
    const history = [
      session(3, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 135, reps: 5, unit: 'lb' }], 'felt strong')]),
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 125, reps: 5, unit: 'lb' }])]),
    ];

    const { lastSession } = deriveExerciseSummaryFromHistory(history, SQUAT, null);

    expect(lastSession).toEqual({
      sessionId: 3,
      startedAt: '2026-07-27T00:00:00Z',
      sets: [{ weight: 135, reps: 5, unit: 'lb' }],
      note: 'felt strong',
    });
  });

  it('skips excludeSessionId when picking lastSession (the live/editing session), matching StatsService#getLastSession', () => {
    const history = [
      session(3, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 135, reps: 5, unit: 'lb' }])]),
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 125, reps: 5, unit: 'lb' }])]),
    ];

    const { lastSession } = deriveExerciseSummaryFromHistory(history, SQUAT, 3);

    expect(lastSession.sessionId).toBe(2);
  });

  it('computes best as the max estimated 1RM across every session, never excluding one, matching StatsService#getBest', () => {
    const history = [
      // Most recent session has a lighter set...
      session(3, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 100, reps: 5, unit: 'lb' }])]),
      // ...but an older session (even one that would be excluded from lastSession) has the real best.
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 225, reps: 5, unit: 'lb' }])]),
    ];

    const { best } = deriveExerciseSummaryFromHistory(history, SQUAT, 3);

    expect(best).toEqual({ weight: 225, reps: 5, durationSeconds: null, unit: 'lb', sessionStartedAt: '2026-07-20T00:00:00Z', est1rm: 262.5 });
  });

  it('compares across units when picking best, but reports the winning set in its own original unit', () => {
    const history = [
      // 140kg x5 (~360lb comparable) clearly beats 200lb x5 (~233lb comparable).
      session(1, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 140, reps: 5, unit: 'kg' }])]),
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 200, reps: 5, unit: 'lb' }])]),
    ];

    const { best } = deriveExerciseSummaryFromHistory(history, SQUAT, null);

    // Assert the winner is reported in its OWN unit/weight, not converted to lb.
    expect(best.unit).toBe('kg');
    expect(best.weight).toBe(140);
  });

  it('compares bodyweight (0-weight) sets by reps directly, matching comparableLb\'s zero-weight branch', () => {
    const history = [
      session(1, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 0, reps: 12, unit: 'lb' }])]),
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 0, reps: 8, unit: 'lb' }])]),
    ];

    const { best } = deriveExerciseSummaryFromHistory(history, SQUAT, null);

    expect(best.reps).toBe(12);
  });

  it('considers every set within the winning session\'s entry, not just the first', () => {
    const history = [
      session(1, '2026-07-27T00:00:00Z', [
        entry(SQUAT, [
          { weight: 95, reps: 5, unit: 'lb' },
          { weight: 135, reps: 5, unit: 'lb' },
        ]),
      ]),
    ];

    const { best } = deriveExerciseSummaryFromHistory(history, SQUAT, null);

    expect(best.weight).toBe(135);
  });
});

// `history` (and the server summary) only ever get INVALIDATED after a write, never optimistically
// written -- and invalidation is a no-op while paused/unreachable. So during an offline or lie-fi
// stretch the derived best freezes while the Log screen keeps showing newly logged sets. These
// cover the fold that reconciles the two; ExerciseDetail.test.jsx covers it end-to-end.
it('dates a best done twice by the first time, as the PRs board does', () => {
  const workout = (id, startedAt) => ({ id, startedAt, entries: [{ exerciseId: 1, sets: [{ weight: 100, reps: 5, unit: 'lb' }] }] });
  const history = [workout(2, '2026-12-10T10:00:00Z'), workout(1, '2026-12-01T10:00:00Z')];
  expect(deriveExerciseSummaryFromHistory(history, 1).best.sessionStartedAt).toBe('2026-12-01T10:00:00Z');
});

describe('mergeBestWithLocalSets', () => {
  const bestOf = (weight, reps, unit = 'lb') => ({ weight, reps, unit, est1rm: 171, sessionStartedAt: '2026-07-01T12:00:00Z' });

  it('returns the server best untouched when there are no local sets', () => {
    const best = bestOf(135, 8);

    expect(mergeBestWithLocalSets(best, [])).toBe(best);
    expect(mergeBestWithLocalSets(best, undefined)).toBe(best);
  });

  it('replaces the best when a local set beats it', () => {
    const merged = mergeBestWithLocalSets(bestOf(135, 8), [{ weight: 185, reps: 8, unit: 'lb' }], '2026-09-20T09:00:00Z');

    expect(merged).toEqual({ weight: 185, reps: 8, unit: 'lb', est1rm: 234.3, sessionStartedAt: '2026-09-20T09:00:00Z' });
  });

  // The Log screen's Best card renders a date. A best that came from a set which hasn't synced has
  // no SERVER session to date it by, but it does have one: the session happening right now.
  it('dates a local best by the live session it was logged into', () => {
    const merged = mergeBestWithLocalSets(null, [{ weight: 185, reps: 8, unit: 'lb' }], '2026-09-20T09:00:00Z');

    expect(merged.sessionStartedAt).toBe('2026-09-20T09:00:00Z');
  });

  // Offline the live session has no id and no startedAt for the person's whole stretch, so there
  // is nothing to date it by but now -- and an undefined date blanks the card's date line for
  // precisely the record just set.
  it('falls back to now when the live session has no start yet', () => {
    const before = Date.now();
    const merged = mergeBestWithLocalSets(null, [{ weight: 185, reps: 8, unit: 'lb' }], undefined);

    expect(Date.parse(merged.sessionStartedAt)).toBeGreaterThanOrEqual(before);
  });

  // The server best is returned AS-IS when it wins, so it keeps its own date rather than being
  // restamped with today's -- the card must say when the record was actually set.
  it('leaves the server best its own date when it wins', () => {
    const best = bestOf(225, 8);

    expect(mergeBestWithLocalSets(best, [{ weight: 185, reps: 8, unit: 'lb' }], '2026-09-20T09:00:00Z').sessionStartedAt).toBe(
      '2026-07-01T12:00:00Z',
    );
  });

  it('keeps the server best when the local set is below it', () => {
    const best = bestOf(225, 8);

    expect(mergeBestWithLocalSets(best, [{ weight: 185, reps: 8, unit: 'lb' }])).toBe(best);
  });

  it('keeps the server best when a local set exactly ties it (strict >, so the recorded one stands)', () => {
    const best = bestOf(135, 8);

    expect(mergeBestWithLocalSets(best, [{ weight: 135, reps: 8, unit: 'lb' }])).toBe(best);
  });

  it('derives a best from local sets alone when the server has none yet', () => {
    // The first-ever set for an exercise, logged offline -- otherwise the card reads "No PR yet"
    // for the whole offline stretch.
    const merged = mergeBestWithLocalSets(null, [{ weight: 100, reps: 5, unit: 'lb' }], '2026-09-20T09:00:00Z');

    expect(merged).toEqual({ weight: 100, reps: 5, unit: 'lb', est1rm: 116.7, sessionStartedAt: '2026-09-20T09:00:00Z' });
  });

  it('picks the strongest of several local sets, not the last one', () => {
    const merged = mergeBestWithLocalSets(null, [
      { weight: 135, reps: 8, unit: 'lb' },
      { weight: 185, reps: 8, unit: 'lb' },
      { weight: 95, reps: 8, unit: 'lb' },
    ]);

    expect(merged.weight).toBe(185);
  });

  it('compares a local kg set against an lb server best on the same comparable scale', () => {
    // The comparison has to go through comparableLb, never raw weight: 100kg x 5 beats 135lb x 5
    // comfortably, but a naive 100 < 135 would decide it the wrong way.
    expect(comparableLb(100, 5, 'kg')).toBeGreaterThan(comparableLb(135, 5, 'lb'));

    const merged = mergeBestWithLocalSets(bestOf(135, 5), [{ weight: 100, reps: 5, unit: 'kg' }], '2026-09-20T09:00:00Z');

    expect(merged).toEqual({ weight: 100, reps: 5, unit: 'kg', est1rm: 116.7, sessionStartedAt: '2026-09-20T09:00:00Z' });
  });

  it('ranks bodyweight sets on reps, not the collapsed Epley estimate', () => {
    // comparableLb returns reps when weight is 0; without that guard every bodyweight set would
    // tie every other one at est1rm 0.
    const merged = mergeBestWithLocalSets({ weight: 0, reps: 10, unit: 'lb', est1rm: 0 }, [{ weight: 0, reps: 12, unit: 'lb' }], '2026-09-20T09:00:00Z');

    expect(merged).toEqual({ weight: 0, reps: 12, unit: 'lb', est1rm: 0, sessionStartedAt: '2026-09-20T09:00:00Z' });
  });

  it('does not let a bodyweight local set displace a loaded server best, however many reps', () => {
    const best = bestOf(25, 8); // 31.7 estimated, against 35 reps
    expect(mergeBestWithLocalSets(best, [{ weight: 0, reps: 35, unit: 'lb' }])).toBe(best);
  });

  it('lets a weighted local set take the best from any number of bodyweight reps', () => {
    const best = { weight: 0, reps: 35, unit: 'lb', est1rm: 0 };
    expect(mergeBestWithLocalSets(best, [{ weight: 25, reps: 8, unit: 'lb' }])).toMatchObject({ weight: 25, reps: 8, est1rm: 31.7 });
  });

  it('skips malformed local rows rather than throwing or ranking them', () => {
    const best = bestOf(135, 8);

    expect(mergeBestWithLocalSets(best, [null, undefined, {}, { weight: 185 }, { reps: 8 }])).toBe(best);
  });

  it('defaults a unitless local set to lb rather than emitting undefined into the card', () => {
    const merged = mergeBestWithLocalSets(null, [{ weight: 185, reps: 8 }]);

    expect(merged.unit).toBe('lb');
  });
});

// The offline twin of ExerciseSummaryDto's bestSessionVolume + volumeKind: the kind over EVERY
// session, the best over the earlier ones only.
describe('deriveExerciseSummaryFromHistory session volume', () => {
  it('measures a bodyweight exercise in reps and excludes the live session', () => {
    const history = [
      session(3, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 0, reps: 30, unit: 'lb' }])]),
      session(2, '2026-07-20T00:00:00Z', [
        entry(SQUAT, [
          { weight: 0, reps: 8, unit: 'lb' },
          { weight: 0, reps: 8, unit: 'lb' },
        ]),
      ]),
    ];

    expect(deriveExerciseSummaryFromHistory(history, SQUAT, 3)).toMatchObject({
      volumeKind: 'reps',
      bestSessionVolume: 16,
    });
  });

  it('measures a hold in seconds', () => {
    const history = [
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 20, reps: 0, durationSeconds: 45, unit: 'lb' }])]),
    ];

    expect(deriveExerciseSummaryFromHistory(history, SQUAT, null)).toMatchObject({
      volumeKind: 'seconds',
      bestSessionVolume: 45,
    });
  });

  // One loaded set anywhere -- including in the session being excluded -- makes it pounds.
  it('decides the kind over the live session too, as the server does', () => {
    const history = [
      session(3, '2026-07-27T00:00:00Z', [entry(SQUAT, [{ weight: 10, reps: 5, unit: 'lb' }])]),
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [{ weight: 0, reps: 20, unit: 'lb' }])]),
    ];

    expect(deriveExerciseSummaryFromHistory(history, SQUAT, 3)).toMatchObject({
      volumeKind: 'load',
      bestSessionVolume: 0,
    });
  });
});

// #326. The server summary the celebration reads can be OUT OF DATE while its refetch is in flight
// (online: one round trip; lie-fi: the whole retry run), because its no-live-session cache entry is
// fetched before a workout and never refreshed when that workout ends. `history` is refreshed after
// every set, so the priors take the STRONGER of the two. A max can only ever raise the bar -- each
// source is at or below the true best -- so it can suppress a false record but never invent one.
describe('mergeBestWithHistory', () => {
  const best = (weight, reps, extra = {}) => ({ weight, reps, unit: 'lb', est1rm: 0, sessionStartedAt: '2026-09-01T12:00:00Z', ...extra });

  it('returns the summary best untouched when history has nothing usable', () => {
    const summaryBest = best(135, 8);

    for (const nothing of [null, undefined, {}, { weight: 'x' }, 'not an object', 42]) {
      expect(mergeBestWithHistory(summaryBest, nothing)).toBe(summaryBest);
    }
  });

  // The false "first time" record: a summary fetched before the only earlier workout.
  it('returns the history best when the summary has none', () => {
    const historyBest = best(0, 10);

    expect(mergeBestWithHistory(null, historyBest)).toBe(historyBest);
    expect(mergeBestWithHistory(undefined, historyBest)).toBe(historyBest);
  });

  it('never lets a malformed summary best beat a real history best, and never throws on one', () => {
    const historyBest = best(0, 10);

    expect(mergeBestWithHistory({}, historyBest)).toBe(historyBest);
    expect(mergeBestWithHistory({ weight: null, reps: 'x' }, historyBest)).toBe(historyBest);
  });

  it('returns null when neither side has a best, and whatever the summary held when both are unusable', () => {
    expect(mergeBestWithHistory(null, null)).toBeNull();
    expect(mergeBestWithHistory(undefined, undefined)).toBeNull();
    const malformed = {};
    expect(mergeBestWithHistory(malformed, null)).toBe(malformed);
  });

  // The realistic one: 12 reps last workout, a summary still saying 10.
  it('takes the history best when it is stronger, keeping its own date', () => {
    const stale = best(0, 10);
    const fresh = best(0, 12, { sessionStartedAt: '2026-09-20T12:00:00Z' });

    expect(mergeBestWithHistory(stale, fresh)).toBe(fresh);
  });

  // ⚠️ The Free-tier guard. `history` is window-clamped for a Free household and the summary is
  // not, so an all-time best from outside the window lives only in the summary. It must still win.
  it('keeps the summary best when it is stronger than anything history can see', () => {
    const allTime = best(225, 5);
    const insideWindow = best(185, 5);

    expect(mergeBestWithHistory(allTime, insideWindow)).toBe(allTime);
  });

  it('keeps the summary best on an exact tie (strict >, so the recorded one stands)', () => {
    const summaryBest = best(135, 8);

    expect(mergeBestWithHistory(summaryBest, best(135, 8))).toBe(summaryBest);
  });

  it('is the identity when both sides are the same object (paused or errored: summary IS derived)', () => {
    const same = best(135, 8);

    expect(mergeBestWithHistory(same, same)).toBe(same);
  });

  it('ranks on comparableValue: reps at bodyweight, seconds for a hold, pounds across units', () => {
    expect(mergeBestWithHistory(best(0, 10), best(0, 11)).reps).toBe(11);
    expect(mergeBestWithHistory(best(0, 0, { durationSeconds: 60 }), best(0, 0, { durationSeconds: 90 })).durationSeconds).toBe(90);
    // 100 kg x 5 is ~257 lb est. 1RM, well above 200 lb x 5.
    const kg = { weight: 100, reps: 5, unit: 'kg', est1rm: 116.7, sessionStartedAt: '2026-09-20T12:00:00Z' };
    expect(mergeBestWithHistory(best(200, 5), kg)).toBe(kg);
  });
});

describe('mergePriorWithHistory', () => {
  it('returns null when neither side has a value', () => {
    expect(mergePriorWithHistory(null, null)).toBeNull();
    expect(mergePriorWithHistory(undefined, undefined)).toBeNull();
    expect(mergePriorWithHistory(null, undefined)).toBeNull();
  });

  it('returns the other side when one has no value', () => {
    expect(mergePriorWithHistory(null, 10)).toBe(10);
    expect(mergePriorWithHistory(135, undefined)).toBe(135);
  });

  it('takes the higher of two values', () => {
    expect(mergePriorWithHistory(10, 12)).toBe(12);
    expect(mergePriorWithHistory(225, 185)).toBe(225);
  });

  // 0 is a genuine prior (a bodyweight lift's top weight, an all-bodyweight history read in pounds),
  // and prDetection/sessionVolume read null and 0 as different answers. Never collapse one into the
  // other.
  it('treats 0 as a real value, not as "none"', () => {
    expect(mergePriorWithHistory(0, null)).toBe(0);
    expect(mergePriorWithHistory(null, 0)).toBe(0);
    expect(mergePriorWithHistory(0, 5)).toBe(5);
  });

  // The server sends BigDecimals, which can arrive as numbers or numeric strings.
  it('accepts numeric strings and ignores anything non-numeric', () => {
    expect(mergePriorWithHistory('135.00', 100)).toBe(135);
    expect(mergePriorWithHistory('abc', 100)).toBe(100);
    expect(mergePriorWithHistory(NaN, null)).toBeNull();
    expect(mergePriorWithHistory(Infinity, 5)).toBe(5);
  });
});

// #326's second half: "Last time" (and the weight prefill it seeds) had the same out-of-date
// summary problem as the record priors. The server's lastSession and deriveLastSession pick the same
// session by the same rule (most recent by startedAt with sets for the exercise, sets in createdAt
// order), so taking the MORE RECENT of the two is taking the fresher answer.
describe('mergeLastSessionWithHistory', () => {
  const last = (sessionId, startedAt, reps = [10], note = null) => ({
    sessionId,
    startedAt,
    sets: reps.map((r) => ({ weight: 0, reps: r, durationSeconds: null, unit: 'lb' })),
    note,
  });

  it('returns null when neither side has a last session', () => {
    expect(mergeLastSessionWithHistory(null, null)).toBeNull();
    expect(mergeLastSessionWithHistory(undefined, undefined)).toBeNull();
  });

  // The exercise-notes flake: a summary fetched before the workout's set had landed.
  it('returns history\'s when the summary has none', () => {
    const fromHistory = last(2, '2026-09-22T12:00:00Z');

    expect(mergeLastSessionWithHistory(null, fromHistory)).toBe(fromHistory);
    expect(mergeLastSessionWithHistory(undefined, fromHistory)).toBe(fromHistory);
  });

  it('returns the summary\'s untouched when history has nothing usable', () => {
    const fromSummary = last(1, '2026-09-20T12:00:00Z');

    for (const nothing of [null, undefined, {}, 'x', 42, { sessionId: 2 }, { sessionId: 2, startedAt: 'not a date', sets: [] }, { sessionId: 2, startedAt: '2026-09-22T12:00:00Z', sets: 'x' }]) {
      expect(mergeLastSessionWithHistory(fromSummary, nothing)).toBe(fromSummary);
    }
  });

  it('never lets a malformed summary entry beat a real history one, and never throws on one', () => {
    const fromHistory = last(2, '2026-09-22T12:00:00Z');

    expect(mergeLastSessionWithHistory({}, fromHistory)).toBe(fromHistory);
    expect(mergeLastSessionWithHistory({ sessionId: 1, startedAt: null, sets: [] }, fromHistory)).toBe(fromHistory);
  });

  it('returns whatever the summary held when both are unusable', () => {
    const malformed = {};

    expect(mergeLastSessionWithHistory(malformed, null)).toBe(malformed);
  });

  // The realistic one: the summary still names the workout before last.
  it('takes history\'s when it names a more recent session', () => {
    const stale = last(1, '2026-09-20T12:00:00Z', [10]);
    const fresh = last(2, '2026-09-22T12:00:00Z', [12], 'felt strong');

    expect(mergeLastSessionWithHistory(stale, fresh)).toBe(fresh);
  });

  // ⚠️ The Free-tier guard: a Free household's history is window-clamped, so it can only ever MISS
  // a session the summary knows, never be ahead of it in a way the summary is not. A more recent
  // summary session wins.
  it('keeps the summary\'s when it names the more recent session', () => {
    const fromSummary = last(3, '2026-09-24T12:00:00Z');

    expect(mergeLastSessionWithHistory(fromSummary, last(2, '2026-09-22T12:00:00Z'))).toBe(fromSummary);
  });

  // Same workout, possibly fetched at different moments: neither copy can be shown to be fresher,
  // so this stays exactly what the screen showed before this change.
  it('keeps the summary\'s copy when both name the same session', () => {
    const fromSummary = last(2, '2026-09-22T12:00:00Z', [10]);

    expect(mergeLastSessionWithHistory(fromSummary, last(2, '2026-09-22T12:00:00Z', [10, 8]))).toBe(fromSummary);
  });

  it('keeps the summary\'s on an exact start-time tie between two sessions (strict >)', () => {
    const fromSummary = last(1, '2026-09-22T12:00:00Z');

    expect(mergeLastSessionWithHistory(fromSummary, last(2, '2026-09-22T12:00:00Z'))).toBe(fromSummary);
  });

  // ExerciseDetail passes the result to an effect's dependency list, so it must be one of its two
  // inputs -- never a freshly built object, which would re-run the effect on every render.
  it('always returns one of its inputs by reference, never a new object', () => {
    const a = last(1, '2026-09-20T12:00:00Z');
    const b = last(2, '2026-09-22T12:00:00Z');

    expect([a, b]).toContain(mergeLastSessionWithHistory(a, b));
    expect([a, b]).toContain(mergeLastSessionWithHistory(b, a));
    expect(mergeLastSessionWithHistory(a, a)).toBe(a);
  });
});

// The session behind bestSessionVolume, for the Log screen's "Last time" card to switch to. Mirrors
// StatsService#getSummary's bestVolumeSession: same exclusion, ties to the EARLIER session, and
// null until there are two earlier sessions (a lone session is a baseline, not a record).
describe('deriveExerciseSummaryFromHistory bestVolumeSession', () => {
  const lift = (weight, reps) => ({ weight, reps, durationSeconds: null, unit: 'lb' });

  it('names none while every earlier one is zero', () => {
    // One set with weight today turns a pull-up's measure to weight, and each bodyweight day before it counts 0.
    const history = [
      session(3, '2026-07-20T00:00:00Z', [entry(SQUAT, [lift(25, 5)])]),
      session(2, '2026-07-13T00:00:00Z', [entry(SQUAT, [lift(0, 9)])]),
      session(1, '2026-07-06T00:00:00Z', [entry(SQUAT, [lift(0, 8)])]),
    ];
    expect(deriveExerciseSummaryFromHistory(history, SQUAT, 3).bestVolumeSession).toBeNull();
  });

  it('names the earlier session with the biggest total, with its sets, excluding the live one', () => {
    const history = [
      session(4, '2026-07-27T00:00:00Z', [entry(SQUAT, [lift(300, 10)])]), // live -- would win
      session(3, '2026-07-20T00:00:00Z', [entry(SQUAT, [lift(100, 9)])]), // last: 900
      session(2, '2026-07-13T00:00:00Z', [entry(SQUAT, [lift(100, 10), lift(110, 8)])]), // 1880
      session(1, '2026-07-06T00:00:00Z', [entry(SQUAT, [lift(100, 5)])]),
    ];

    const summary = deriveExerciseSummaryFromHistory(history, SQUAT, 4);

    expect(summary.bestVolumeSession).toEqual({
      sessionId: 2,
      startedAt: '2026-07-13T00:00:00Z',
      sets: [lift(100, 10), lift(110, 8)],
    });
    expect(summary.bestSessionVolume).toBe(1880);
    expect(summary.lastSession.sessionId).toBe(3);
  });

  // Offline there is no live session id, so the live session is excluded by start time.
  it('excludes the live session by start time when it has no id', () => {
    const history = [
      session(4, '2026-07-27T00:00:00Z', [entry(SQUAT, [lift(300, 10)])]),
      session(3, '2026-07-20T00:00:00Z', [entry(SQUAT, [lift(100, 9)])]),
      session(2, '2026-07-13T00:00:00Z', [entry(SQUAT, [lift(100, 10)])]),
    ];

    const summary = deriveExerciseSummaryFromHistory(history, SQUAT, null, '2026-07-27T00:00:00Z');

    expect(summary.bestVolumeSession.sessionId).toBe(2);
  });

  it('gives a tie to the EARLIER session, the one that took the record', () => {
    const history = [
      session(3, '2026-07-20T00:00:00Z', [entry(SQUAT, [lift(100, 10)])]),
      session(2, '2026-07-13T00:00:00Z', [entry(SQUAT, [lift(100, 10)])]),
      session(1, '2026-07-06T00:00:00Z', [entry(SQUAT, [lift(50, 10)])]),
    ];

    expect(deriveExerciseSummaryFromHistory(history, SQUAT, null).bestVolumeSession.sessionId).toBe(2);
  });

  it('is null with only one earlier session, though its total is still the prior', () => {
    const history = [
      session(2, '2026-07-20T00:00:00Z', [entry(SQUAT, [lift(100, 5)])]),
      session(1, '2026-07-13T00:00:00Z', [entry(SQUAT, [lift(100, 10)])]),
    ];

    const summary = deriveExerciseSummaryFromHistory(history, SQUAT, 2);

    expect(summary.bestVolumeSession).toBeNull();
    expect(summary.bestSessionVolume).toBe(1000);
  });

  it('ranks a bodyweight exercise by total reps', () => {
    const history = [
      session(3, '2026-07-20T00:00:00Z', [entry(SQUAT, [lift(0, 10)])]),
      session(2, '2026-07-13T00:00:00Z', [entry(SQUAT, [lift(0, 8), lift(0, 8)])]),
    ];

    expect(deriveExerciseSummaryFromHistory(history, SQUAT, null).bestVolumeSession.sessionId).toBe(2);
  });
});

// The best-volume session gets the same summary-vs-history check "Last time" does, ranked the way
// the record is: the bigger total wins, a tie between two sessions goes to the earlier one.
describe('mergeBestVolumeSessionWithHistory', () => {
  const best = (sessionId, startedAt, weights) => ({
    sessionId,
    startedAt,
    sets: weights.map((w) => ({ weight: w, reps: 10, durationSeconds: null, unit: 'lb' })),
  });

  it('returns whichever side has a usable one', () => {
    const fromSummary = best(1, '2026-09-20T12:00:00Z', [100]);
    const fromHistory = best(2, '2026-09-22T12:00:00Z', [100]);

    expect(mergeBestVolumeSessionWithHistory(null, null, 'load')).toBeNull();
    expect(mergeBestVolumeSessionWithHistory(fromSummary, null, 'load')).toBe(fromSummary);
    expect(mergeBestVolumeSessionWithHistory(fromSummary, { sessionId: 3 }, 'load')).toBe(fromSummary);
    expect(mergeBestVolumeSessionWithHistory(undefined, fromHistory, 'load')).toBe(fromHistory);
  });

  // #326's shape: the summary predates a bigger session history already holds.
  it("takes history's when its session has the bigger total", () => {
    const stale = best(1, '2026-09-20T12:00:00Z', [100]);
    const fresh = best(2, '2026-09-22T12:00:00Z', [100, 100]);

    expect(mergeBestVolumeSessionWithHistory(stale, fresh, 'load')).toBe(fresh);
  });

  // The Free-tier guard: a window-clamped history can only MISS the summary's older, bigger session.
  it("keeps the summary's when its session has the bigger total", () => {
    const fromSummary = best(1, '2025-01-20T12:00:00Z', [200, 200]);

    expect(mergeBestVolumeSessionWithHistory(fromSummary, best(2, '2026-09-22T12:00:00Z', [100]), 'load')).toBe(
      fromSummary,
    );
  });

  it("keeps the summary's copy when both name the same session", () => {
    const fromSummary = best(1, '2026-09-20T12:00:00Z', [100]);

    expect(mergeBestVolumeSessionWithHistory(fromSummary, best(1, '2026-09-20T12:00:00Z', [100, 50]), 'load')).toBe(
      fromSummary,
    );
  });

  it('gives an equal total to the earlier session', () => {
    const earlier = best(1, '2026-09-20T12:00:00Z', [100]);
    const later = best(2, '2026-09-22T12:00:00Z', [100]);

    expect(mergeBestVolumeSessionWithHistory(later, earlier, 'load')).toBe(earlier);
    expect(mergeBestVolumeSessionWithHistory(earlier, later, 'load')).toBe(earlier);
  });
});

describe('historyWithSavedSets', () => {
  const set = (reps) => ({ weight: 100, reps, unit: 'lb' });
  const history = [
    session(3, '2026-07-27T00:00:00Z', [entry(BENCH, [set(3)])]),
    session(1, '2026-07-20T00:00:00Z', [entry(SQUAT, [set(1)], 'felt strong')]),
  ];

  it('hands back the same History when there is nothing to add', () => {
    expect(historyWithSavedSets(history, SQUAT, [])).toBe(history);
  });

  it('puts a workout History lacks in by its start, with all its sets', () => {
    const missing = { id: 2, startedAt: '2026-07-25T00:00:00Z' };
    const merged = historyWithSavedSets(history, SQUAT, [
      { session: missing, set: set(5) },
      { session: missing, set: set(6) },
    ]);

    expect(merged.map((s) => s.id)).toEqual([3, 2, 1]);
    expect(merged[1].entries).toEqual([{ exerciseId: SQUAT, sets: [set(5), set(6)], note: null }]);
  });

  it('puts the oldest workout last', () => {
    const merged = historyWithSavedSets(history, SQUAT, [{ session: { id: 9, startedAt: '2026-07-01T00:00:00Z' }, set: set(5) }]);
    expect(merged.map((s) => s.id)).toEqual([3, 1, 9]);
  });

  it('adds to a workout History already holds, without writing to the cached one', () => {
    const before = structuredClone(history);
    const merged = historyWithSavedSets(history, SQUAT, [
      { session: history[1], set: set(2) },
      { session: history[0], set: set(7) },
    ]);

    expect(merged[1].entries).toEqual([entry(SQUAT, [set(1), set(2)], 'felt strong')]);
    expect(merged[0].entries.map((e) => [e.exerciseId, e.sets.length])).toEqual([[BENCH, 1], [SQUAT, 1]]);
    expect(history).toEqual(before);
  });
});

// "Last time — — —" hid the workout with the numbers in it (Duet, 2026-12-25). Same rule as
// StatsService#buildLastSession.
describe('workouts saved without numbers', () => {
  const unknown = { weight: 0, reps: 0, unit: 'lb', weightNotRecorded: true, repsNotRecorded: true };
  const known = { weight: 135, reps: 8, unit: 'lb' };
  const newer = session(2, '2026-12-24T12:00:00Z', [entry(SQUAT, [unknown])]);
  const older = session(1, '2026-12-20T12:00:00Z', [entry(SQUAT, [known])]);

  it('last time passes over them to one with numbers, and falls back to the latest', () => {
    expect(deriveExerciseSummaryFromHistory([newer, older], SQUAT, null).lastSession.sessionId).toBe(1);
    expect(deriveExerciseSummaryFromHistory([newer], SQUAT, null).lastSession.sessionId).toBe(2);
  });

  it('a cached summary naming one loses to a workout with numbers, however old', () => {
    const of = (s) => ({ sessionId: s.id, startedAt: s.startedAt, sets: s.entries[0].sets, note: null });
    expect(mergeLastSessionWithHistory(of(newer), of(older)).sessionId).toBe(1);
    expect(mergeLastSessionWithHistory(of(older), of(newer)).sessionId).toBe(1);
  });

  it('lastKnownNumbers finds the latest of each, skipping the workout in view', () => {
    const repsOnly = { ...unknown, reps: 12, repsNotRecorded: false };
    const middle = session(3, '2026-12-22T12:00:00Z', [entry(SQUAT, [repsOnly])]);
    expect(lastKnownNumbers([newer, middle, older], SQUAT, null)).toEqual({ weighed: known, counted: repsOnly });
    expect(lastKnownNumbers([older], SQUAT, 1)).toEqual({ weighed: null, counted: null });
    expect(lastKnownNumbers(undefined, SQUAT, null)).toEqual({ weighed: null, counted: null });
  });
});

// A timed routine keeps its own, lighter weights, so Log starts from what was lifted outside one.
describe('startingSession and startingSets', () => {
  const own = (weight, reps = 8) => ({ weight, reps, unit: 'lb' });
  const timed = (weight, reps = 12) => ({ ...own(weight, reps), elapsedSeconds: 40 });
  const last = (sessionId, startedAt, sets) => ({ sessionId, startedAt, sets });
  const history = [
    session(3, '2026-12-26T10:00:00Z', [{ exerciseId: SQUAT, sets: [timed(25), timed(25)] }]),
    session(2, '2026-12-24T10:00:00Z', [{ exerciseId: SQUAT, sets: [own(45), timed(25)] }]),
    session(1, '2026-12-20T10:00:00Z', [{ exerciseId: SQUAT, sets: [own(40)] }]),
  ];
  const latest = last(3, '2026-12-26T10:00:00Z', [timed(25), timed(25)]);

  it('passes over a timed routine for the last sets outside one', () => {
    expect(startingSession(history, SQUAT, latest, null)).toEqual(last(2, '2026-12-24T10:00:00Z', [own(45)]));
  });

  it('stands on the last workout itself when that was outside one, newer than History or not', () => {
    const newer = last(9, '2026-12-27T10:00:00Z', [own(50)]);
    expect(startingSession(history, SQUAT, newer, null)).toBe(newer);
  });

  it('falls back to the timed routine when there is nothing else', () => {
    expect(startingSession([history[0]], SQUAT, latest, null)).toBe(latest);
    expect(startingSession([], SQUAT, latest, null)).toBe(latest);
    expect(startingSession(history, BENCH, null, null)).toBeNull();
  });

  it('leaves out the workout in view, and any after a past one', () => {
    expect(startingSession(history, SQUAT, latest, 2).sessionId).toBe(1);
    expect(startingSession(history, SQUAT, null, null, '2026-12-24T10:00:00Z').sessionId).toBe(1);
  });

  it("knows a Countdown's time for a timed routine's", () => {
    const hold = { weight: 0, reps: 0, durationSeconds: 40 };
    const past = [session(1, '2026-12-20T10:00:00Z', [{ exerciseId: SQUAT, sets: [{ ...hold, durationSeconds: 90 }] }])];
    expect(startingSession(past, SQUAT, last(2, '2026-12-22T10:00:00Z', [{ ...hold, clockTimed: true }]), null).sets[0].durationSeconds).toBe(90);
  });

  it("counts today's sets from the first one outside the routine", () => {
    const start = last(2, '2026-12-24T10:00:00Z', [own(45)]);
    expect(startingSets([timed(25), own(50)], start)).toEqual([own(50)]);
    expect(startingSets([timed(25)], start)).toEqual([]);
    expect(startingSets([timed(25)], latest)).toEqual([timed(25)]);
    expect(startingSets([timed(25)], null)).toEqual([timed(25)]);
  });
});
