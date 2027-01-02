import { describe, expect, it } from 'vitest';
import { progressOfRun, routineProgress, routineQuestion, stepForOutsideSet } from './routineProgress';

// A B C D E, one exercise each.
const fiveSteps = [10, 20, 30, 40, 50].map((exerciseId) => ({ exerciseId }));
// bench, row, bench -- the same exercise at two positions.
const benchRowBench = [1, 2, 1].map((exerciseId) => ({ exerciseId }));

describe('routineProgress', () => {
  it('does not mark a step done just because it is behind the current position', () => {
    // Skipped straight from A to D without logging anything.
    const { done, skipped } = routineProgress(fiveSteps, 3, []);

    expect(done).toEqual([false, false, false, false, false]);
    expect(skipped).toEqual([true, true, true, false, false]);
  });

  it('marks a step done once a set is logged at it', () => {
    const { done, skipped } = routineProgress(fiveSteps, 1, [0]);

    expect(done).toEqual([true, false, false, false, false]);
    expect(skipped).toEqual([false, false, false, false, false]);
  });

  // The "machine was taken" case: A done, B and C skipped, D done, then back to B to fill it in.
  it('keeps later completed steps done after going back to an earlier skipped one', () => {
    const { done, skipped } = routineProgress(fiveSteps, 1, [0, 3]);

    expect(done).toEqual([true, false, false, true, false]);
    // C sits AHEAD of the current step but was passed over, so it still reads as skipped; E was
    // never reached, so it is upcoming.
    expect(skipped).toEqual([false, false, true, false, false]);
  });

  it('is not done by warm-ups, counts only the sets after them, and is done again when the mark comes off', () => {
    const steps = [{ id: 1, exerciseId: 10 }, { id: 2, exerciseId: 20 }];
    const at = (...sets) => routineProgress(steps, 0, [0], sets.map((warmup) => ({ stepId: 1, ...(warmup == null ? {} : { warmup }) })));
    const count = (logged) => [{ logged }, { logged: 0 }];
    expect(at(true)).toMatchObject({ done: [false, false], sets: count(0) });
    expect(at(true, null)).toMatchObject({ sets: count(1) });
    expect(at(false, null)).toMatchObject({ done: [true, false], sets: count(2) });
  });

  it('is done by warm-ups at a step in the warm-up, marked or not, and still not at any other', () => {
    const steps = [{ id: 1, exerciseId: 10, section: 'warmup' }, { id: 2, exerciseId: 10, section: 'main' }];
    const sets = [{ stepId: 1, warmup: true }, { stepId: 1 }, { stepId: 2, warmup: true }];
    expect(routineProgress(steps, 1, [0, 1], sets, [2, 1])).toMatchObject({ done: [true, false], sets: [{ logged: 2, of: 2 }, { logged: 0, of: 1 }] });
  });

  it('turns a filled-in skipped step done', () => {
    const { done, skipped } = routineProgress(fiveSteps, 2, [0, 3, 1]);

    expect(done).toEqual([true, true, false, true, false]);
    expect(skipped).toEqual([false, false, false, false, false]);
  });

  it('keeps the two positions of a repeated exercise apart', () => {
    const { done, skipped } = routineProgress(benchRowBench, 1, [0]);

    expect(done).toEqual([true, false, false]);
    expect(skipped).toEqual([false, false, false]);
  });

  it('does not credit the first position of a repeated exercise with work logged at the second', () => {
    const { done, skipped } = routineProgress(benchRowBench, 2, [2]);

    expect(done).toEqual([false, false, true]);
    expect(skipped).toEqual([true, true, false]);
  });

  describe('nextIndex', () => {
    it('is the next step ahead that is not done', () => {
      expect(routineProgress(fiveSteps, 0, [0]).nextIndex).toBe(1);
    });

    it('skips over steps ahead that are already done', () => {
      // Back on B with D done: after B comes C, and after C comes E -- not D again.
      expect(routineProgress(fiveSteps, 1, [0, 3]).nextIndex).toBe(2);
      expect(routineProgress(fiveSteps, 2, [0, 3]).nextIndex).toBe(4);
    });

    it('is null on the last step', () => {
      expect(routineProgress(fiveSteps, 4, []).nextIndex).toBeNull();
    });

    it('is null when every step ahead is done, even with skipped steps behind', () => {
      // Forward only: a deliberately skipped step behind you must not stop you finishing.
      expect(routineProgress(fiveSteps, 2, [3, 4]).nextIndex).toBeNull();
    });
  });
});

describe('a set logged outside the routine, its exercise opened from the picker', () => {
  const at = (loggedSteps, exerciseId, setCounts) =>
    stepForOutsideSet({ exercises: benchRowBench }, routineProgress(benchRowBench, 1, loggedSteps, [], setCounts), exerciseId);

  it("counts at the exercise's first position, or where its work already went", () => {
    expect(at([], 1)).toBe(0);
    expect(at([2], 1)).toBe(2);
  });

  it('counts nowhere for an exercise the routine lacks, or a step with a number of sets', () => {
    expect(at([], 9)).toBeNull();
    expect(at([], 1, [3, null, null])).toBeNull();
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
    });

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
    expect(routineQuestion(routine, left)).toEqual({ name: 'Upper Body', status: '2 of 3 done', skipped: [], hadSets: true, finished: false });
    expect(routineQuestion(routine, progress(0, at(11, 1)))).toMatchObject({ status: '0 of 3 done', hadSets: true });
  });

  it('counts at least one for a step recorded by a build that kept no sets', () => {
    const old = progressOfRun(routine, { routineIndex: 0, routineLoggedSteps: [0, 1], routineSets: undefined });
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
    const progress = routineProgress(fiveSteps, 2, [0]);
    expect(routineQuestion(routine, progress)).toEqual({ name: 'Push Day', status: '1 of 5 done', skipped: [fiveSteps[1].exerciseId], hadSets: true, finished: false });
  });

  it('counts every step not done when nothing is left ahead (Finish)', () => {
    const progress = routineProgress(fiveSteps, 4, [0, 4]);
    expect(routineQuestion(routine, progress)).toMatchObject({ status: '2 of 5 done', skipped: fiveSteps.slice(1, 4).map((s) => s.exerciseId) });
  });

  it('names no exercise for a step passed over that was done at another of its places', () => {
    const twice = { name: 'Push Day', exercises: [{ exerciseId: 1 }, { exerciseId: 2 }, { exerciseId: 1 }] };
    expect(routineQuestion(twice, routineProgress(twice.exercises, 2, [0, 1])).skipped).toEqual([null]);
  });

  it('is finished once every step is done, wherever the routine is', () => {
    const progress = routineProgress(fiveSteps, 1, [0, 1, 2, 3, 4]);
    expect(routineQuestion(routine, progress).finished).toBe(true);
  });

  it('has no sets when no step is done', () => {
    const progress = routineProgress(fiveSteps, 0, []);
    expect(routineQuestion(routine, progress)).toEqual({ name: 'Push Day', status: '0 of 5 done', skipped: [], hadSets: false, finished: false });
  });
});
