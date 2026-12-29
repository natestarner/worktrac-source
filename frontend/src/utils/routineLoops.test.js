import { describe, expect, it } from 'vitest';
import { selfPacedCircuits } from '../test/circuitRoutine';
import { loopAt, loopsOf, restsAfter, targetAt } from './routineLoops';
import { progressOfRun } from './routineProgress';

// Going around a superset or circuit by hand: Bench + Row ×3, Squat, then Curl + Dip + Plank ×2.
const routine = selfPacedCircuits();
const [BENCH, ROW, SQUAT, CURL, , PLANK] = [0, 1, 2, 3, 4, 5];

// A run: the steps logged at, in order; 'n' is a tap on Next, a number with '@' a jump to that step.
function play(moves, on = routine) {
  let place = { routineIndex: 0, routineLoggedSteps: [], routineSets: [], routineLeftAt: {} };
  const go = (index) => {
    const last = place.routineSets[place.routineSets.length - 1]?.id ?? null;
    place = { ...place, routineIndex: index, routineLeftAt: { ...place.routineLeftAt, [place.routineIndex]: last } };
  };
  for (const [n, move] of moves.entries()) {
    if (move === 'next') go(progressOfRun(on, place).nextIndex);
    else if (move === 'log') {
      const index = place.routineIndex;
      place = {
        ...place,
        routineLoggedSteps: [...new Set([...place.routineLoggedSteps, index])],
        routineSets: [...place.routineSets, { id: `s${n}`, stepId: on.exercises[index].id }],
      };
    } else go(move);
  }
  return { at: place.routineIndex, place, ...progressOfRun(on, place) };
}
const times = (n, ...moves) => Array.from({ length: n }, () => moves).flat();

describe('Next in a superset', () => {
  it('goes around it until every round is done, then on', () => {
    expect(play(['log']).nextIndex).toBe(ROW);
    expect(play(['log', 'next', 'log']).nextIndex).toBe(BENCH);
    expect(play(times(5, 'log', 'next')).at).toBe(ROW);
    expect(play([...times(5, 'log', 'next'), 'log'])).toMatchObject({ nextIndex: SQUAT, ready: true });
  });

  it('stands out once a set is logged here, and not before', () => {
    expect(play([]).ready).toBe(false);
    expect(play(['log']).ready).toBe(true);
    expect(play(['log', 'next']).ready).toBe(false);
    // Outside a group it is the planned sets that say so (RoutineBar).
    expect(play([SQUAT, 'log']).ready).toBeUndefined();
  });

  it('leaves the group from its last exercise when nothing was logged in it since', () => {
    // Stepping through a routine to look at it always gets to the end.
    expect(play(['next', 'next']).at).toBe(SQUAT);
    // One of the two done, the other skipped: still going around.
    expect(play(['log', 'next']).nextIndex).toBe(BENCH);
    // Once around, then only looking: on.
    expect(play(['log', 'next', 'log', 'next', 'next']).nextIndex).toBe(SQUAT);
  });

  it('goes on around the one left behind', () => {
    // Two sets of Bench in a row: Row is behind, then both go on together.
    expect(play(['log', 'log', 'next', 'log'])).toMatchObject({ nextIndex: BENCH, ready: false });
  });

  it('still goes on after a set of it was deleted', () => {
    const { place } = play(['log', 'next', 'log', 'next']);
    const gone = { ...place, routineSets: place.routineSets.slice(0, 1) };
    expect(progressOfRun(routine, gone).nextIndex).toBe(ROW);
  });

  it('goes around three, from the last to the first', () => {
    expect(play([CURL, 'log', 'next', 'log', 'next', 'log'])).toMatchObject({ at: PLANK, nextIndex: CURL });
  });
});

describe('how far a superset is', () => {
  it('counts its rounds as the sets of every exercise in it', () => {
    expect(play(['log']).sets.map((s) => s.of)).toEqual([3, 3, null, 2, 2, 2]);
    expect(play(['log', 'log', 'log']).done.slice(0, 2)).toEqual([true, false]);
  });

  it('says the round under way, and still the last one once its set is in', () => {
    const round = (...moves) => play(moves).round?.number;
    expect(round()).toBe(1);
    expect(round('log')).toBe(1);
    expect(round('log', 'next', 'log', 'next')).toBe(2);
    expect(play(times(3, 'log', 'next', 'log', 'next')).round).toBeUndefined();
    expect(play(['log', 'log', 'log', 'log']).round).toEqual({ number: 3, of: 3 });
  });
});

describe('the rest', () => {
  it('starts after the last exercise of the group, not between', () => {
    expect(restsAfter(routine, BENCH, [1, 0, 0, 0, 0, 0])).toBe(false);
    expect(restsAfter(routine, ROW, [1, 1, 0, 0, 0, 0])).toBe(true);
  });

  it('starts when a round is completed out of order, or an exercise is done twice in a row', () => {
    expect(restsAfter(routine, BENCH, [1, 1, 0, 0, 0, 0])).toBe(true);
    expect(restsAfter(routine, BENCH, [2, 0, 0, 0, 0, 0])).toBe(true);
  });

  it('starts after every set anywhere else', () => {
    expect(restsAfter(routine, SQUAT, [0, 0, 1, 0, 0, 0])).toBe(true);
  });
});

describe('which groups there are to go around', () => {
  it('has the ones that repeat, with two or more exercises', () => {
    expect(loopsOf(routine).map((l) => [l.name, l.steps, l.rounds])).toEqual([
      ['Superset', [0, 1], 3],
      ['Circuit', [3, 4, 5], 2],
    ]);
  });

  it('has none for one at a time, one exercise or a timed routine', () => {
    const straight = selfPacedCircuits({ circuits: routine.circuits.map((c) => ({ ...c, oneAtATime: true })) });
    expect(loopsOf(straight)).toEqual([]);
    expect(loopAt(straight, 0)).toMatchObject({ rounds: 3, around: false });
    expect(loopsOf({ ...routine, routineType: 'timed' })).toEqual([]);
    expect(loopsOf({ routineType: 'standard', rounds: 3, exercises: routine.exercises })).toEqual([]);
  });
});

describe('what to aim for in a group', () => {
  it('is the weight and reps, with the rounds as the number of sets', () => {
    const step = { ...routine.exercises[0], targetWeight: 135, targetReps: 8, targetUnit: 'lb', targetSetCount: 5 };
    expect(targetAt(routine, 0, step)).toMatchObject({ count: 3, sets: [{ targetWeight: 135, targetReps: 8 }] });
  });

  it('is nothing where only the rounds say how much, or it is somebody else’s', () => {
    expect(targetAt(routine, 0, routine.exercises[0])).toBeNull();
    expect(targetAt(routine, 0, { ...routine.exercises[0], targetReps: 8, ownTarget: false })).toBeNull();
  });
});
