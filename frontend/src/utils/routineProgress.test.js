import { describe, expect, it } from 'vitest';
import { progressOfRun, routineProgress, routineQuestion } from './routineProgress';

// A B C D E, one exercise each.
const fiveSteps = [10, 20, 30, 40, 50].map((exerciseId) => ({ exerciseId }));
// bench, row, bench -- the same exercise at two positions.
const benchRowBench = [1, 2, 1].map((exerciseId) => ({ exerciseId }));

describe('routineProgress', () => {
  it('does not mark a step done just because it is behind the current position', () => {
    // Skipped straight from A to D without logging anything.
    const { done, skipped } = routineProgress(fiveSteps, 3, [], new Set());

    expect(done).toEqual([false, false, false, false, false]);
    expect(skipped).toEqual([true, true, true, false, false]);
  });

  it('marks a step done once a set is logged at it', () => {
    const { done, skipped } = routineProgress(fiveSteps, 1, [0], new Set([10]));

    expect(done).toEqual([true, false, false, false, false]);
    expect(skipped).toEqual([false, false, false, false, false]);
  });

  // The "machine was taken" case: A done, B and C skipped, D done, then back to B to fill it in.
  it('keeps later completed steps done after going back to an earlier skipped one', () => {
    const { done, skipped } = routineProgress(fiveSteps, 1, [0, 3], new Set([10, 40]));

    expect(done).toEqual([true, false, false, true, false]);
    // C sits AHEAD of the current step but was passed over, so it still reads as skipped; E was
    // never reached, so it is upcoming.
    expect(skipped).toEqual([false, false, true, false, false]);
  });

  it('is not done by warm-ups, counts only the sets after them, and is done again when the mark comes off', () => {
    const steps = [{ id: 1, exerciseId: 10 }, { id: 2, exerciseId: 20 }];
    const at = (...sets) => routineProgress(steps, 0, [0], new Set([10]), sets.map((warmup) => ({ stepId: 1, ...(warmup == null ? {} : { warmup }) })));
    const count = (logged) => [{ logged }, { logged: 0 }];
    expect(at(true)).toMatchObject({ done: [false, false], sets: count(0) });
    expect(at(true, null)).toMatchObject({ sets: count(1) });
    expect(at(false, null)).toMatchObject({ done: [true, false], sets: count(2) });
  });

  it('turns a filled-in skipped step done', () => {
    const { done, skipped } = routineProgress(fiveSteps, 2, [0, 3, 1], new Set([10, 20, 40]));

    expect(done).toEqual([true, true, false, true, false]);
    expect(skipped).toEqual([false, false, false, false, false]);
  });

  // Online, a set drops out of useSessionEntries the moment it syncs and is back once history's
  // refetch lands. Finishing inside that window used to count the step just logged as skipped.
  it('keeps a recorded step done while its just-synced set is missing from the session', () => {
    const { done, skipped, nextIndex } = routineProgress(fiveSteps, 1, [0, 1], new Set());

    expect(done).toEqual([true, true, false, false, false]);
    expect(skipped).toEqual([false, false, false, false, false]);
    expect(nextIndex).toBe(2);
  });

  it('keeps the two positions of a repeated exercise apart', () => {
    const { done, skipped } = routineProgress(benchRowBench, 1, [0], new Set([1]));

    expect(done).toEqual([true, false, false]);
    expect(skipped).toEqual([false, false, false]);
  });

  it('does not credit the first position of a repeated exercise with work logged at the second', () => {
    const { done, skipped } = routineProgress(benchRowBench, 2, [2], new Set([1]));

    expect(done).toEqual([false, false, true]);
    expect(skipped).toEqual([true, true, false]);
  });

  it("credits a set logged outside the routine to that exercise's first position", () => {
    // Bench was logged from the picker (or before starting), so no step was recorded.
    const { done } = routineProgress(benchRowBench, 1, [], new Set([1]));

    expect(done).toEqual([true, false, false]);
  });

  describe('nextIndex', () => {
    it('is the next step ahead that is not done', () => {
      expect(routineProgress(fiveSteps, 0, [0], new Set([10])).nextIndex).toBe(1);
    });

    it('skips over steps ahead that are already done', () => {
      // Back on B with D done: after B comes C, and after C comes E -- not D again.
      expect(routineProgress(fiveSteps, 1, [0, 3], new Set([10, 40])).nextIndex).toBe(2);
      expect(routineProgress(fiveSteps, 2, [0, 3], new Set([10, 40])).nextIndex).toBe(4);
    });

    it('is null on the last step', () => {
      expect(routineProgress(fiveSteps, 4, [], new Set()).nextIndex).toBeNull();
    });

    it('is null when every step ahead is done, even with skipped steps behind', () => {
      // Forward only: a deliberately skipped step behind you must not stop you finishing.
      expect(routineProgress(fiveSteps, 2, [3, 4], new Set([40, 50])).nextIndex).toBeNull();
    });
  });
});

// Nate, 2026-12-26: "Yes, fresh". A second routine in the same workout came up with the first one's
// exercises already checked.
describe('a routine started partway through a workout', () => {
  const routine = { exercises: [{ exerciseId: 1 }, { exerciseId: 2 }] };
  const place = { routineIndex: 0, routineLoggedSteps: [], routineSets: [], routineRun: { startedAt: '2026-12-26T12:00:00Z' } };
  const at = (exerciseId, loggedAt) => ({ exerciseId, sets: [{ id: exerciseId, loggedAt }] });

  it('counts only what was logged since it began', () => {
    const entries = [at(1, '2026-12-26T11:50:00Z'), at(2, '2026-12-26T12:05:00Z')];
    expect(progressOfRun(routine, place, entries).done).toEqual([false, true]);
  });

  it('counts a set with no time, and everything for a run from a build that kept no start', () => {
    expect(progressOfRun(routine, place, [at(1, undefined)]).done).toEqual([true, false]);
    expect(progressOfRun(routine, { ...place, routineRun: null }, [at(1, '2026-12-26T11:50:00Z')]).done).toEqual([true, false]);
  });
});

// The routine question's facts, shared by the routine card's Finish / End routine and the session
// bar's End workout during a routine.
describe('progressOfRun', () => {
  it('credits an exercise only when its session entry holds a set, like routineProgress over those ids', () => {
    const routine = { exercises: [{ exerciseId: 1 }, { exerciseId: 2 }, { exerciseId: 3 }] };
    const entries = [
      { exerciseId: 1, sets: [{ id: 'a' }] },
      { exerciseId: 2, sets: [] },
    ];
    expect(progressOfRun(routine, { routineIndex: 1, routineLoggedSteps: [], routineSets: [] }, entries)).toEqual(routineProgress(routine.exercises, 1, [], new Set([1])));
  });
});

describe('a step with a number of sets', () => {
  const routine = {
    name: 'Upper Body',
    exercises: [
      { id: 11, exerciseId: 1, targetSetCount: 3 },
      { id: 12, exerciseId: 2 },
      { id: 13, exerciseId: 1, targetSetCount: 2 },
    ],
  };
  const at = (stepId, n) => Array.from({ length: n }, (_, i) => ({ id: `${stepId}-${i}`, stepId }));
  const progress = (routineIndex, routineSets, over = {}) =>
    progressOfRun({ ...routine, ...over }, {
      routineIndex,
      routineLoggedSteps: [...new Set(routineSets.map((s) => routine.exercises.findIndex((e) => e.id === s.stepId)))],
      routineSets,
    }, [{ exerciseId: 1, sets: [{}, {}, {}, {}] }]);

  it('is done at that many, counting only the sets logged at it', () => {
    expect(progress(0, at(11, 2)).done).toEqual([false, false, false]);
    expect(progress(0, at(11, 2)).sets).toEqual([{ logged: 2, of: 3 }, { logged: 0, of: null }, { logged: 0, of: 2 }]);
    expect(progress(0, at(11, 3)).done).toEqual([true, false, false]);
    expect(progress(0, at(11, 4)).done).toEqual([true, false, false]);
  });

  it('is neither done nor skipped when left with some of them, and the ending says so', () => {
    const left = progress(2, [...at(11, 2), ...at(12, 1), ...at(13, 2)]);
    expect(left.done).toEqual([false, true, true]);
    expect(left.skipped).toEqual([false, false, false]);
    expect(routineQuestion(routine, left)).toEqual({ name: 'Upper Body', status: '2 of 3 done', hadSets: true, finished: false });
    expect(routineQuestion(routine, progress(0, at(11, 1)))).toMatchObject({ status: '0 of 3 done', hadSets: true });
  });

  it('counts at least one for a step recorded by a build that kept no sets', () => {
    const old = progressOfRun(routine, { routineIndex: 0, routineLoggedSteps: [0, 1], routineSets: undefined }, []);
    expect(old.sets.map((s) => s.logged)).toEqual([1, 1, 0]);
    expect(old.done).toEqual([false, true, false]);
  });

  it('means nothing on a timed routine, or when the target is somebody else’s', () => {
    expect(progress(0, at(11, 1), { routineType: 'timed' }).done[0]).toBe(true);
    const theirs = { exercises: [{ ...routine.exercises[0], ownTarget: false }] };
    expect(progress(0, at(11, 1), theirs).done).toEqual([true]);
  });
});

describe('routineQuestion', () => {
  const routine = { name: 'Push Day', exercises: fiveSteps };

  it("counts the pills' skipped steps on an early end", () => {
    // On C with A done and B passed over; D and E are still ahead.
    const progress = routineProgress(fiveSteps, 2, [0], new Set([10]));
    expect(routineQuestion(routine, progress)).toEqual({ name: 'Push Day', status: '1 of 5 done · 1 skipped', hadSets: true, finished: false });
  });

  it('counts every step not done when nothing is left ahead (Finish)', () => {
    const progress = routineProgress(fiveSteps, 4, [0, 4], new Set([10, 50]));
    expect(routineQuestion(routine, progress).status).toBe('2 of 5 done · 3 skipped');
  });

  it('is finished once every step is done, wherever the routine is', () => {
    const progress = routineProgress(fiveSteps, 1, [0, 1, 2, 3, 4], new Set([10, 20, 30, 40, 50]));
    expect(routineQuestion(routine, progress).finished).toBe(true);
  });

  it('has no sets when no step is done', () => {
    const progress = routineProgress(fiveSteps, 0, [], new Set());
    expect(routineQuestion(routine, progress)).toEqual({ name: 'Push Day', status: '0 of 5 done', hadSets: false, finished: false });
  });
});
