import { describe, expect, it } from 'vitest';
import { formatRunLength, groupByRoutine, nthTimeOf, ordinal, programOf, secondsBetween, timesDoneLabel } from './routineRuns';

describe('routineRuns', () => {
  it('says how often a routine has been done, and nothing for never', () => {
    expect(timesDoneLabel(0)).toBeNull();
    expect(timesDoneLabel(undefined)).toBeNull();
    expect(timesDoneLabel(1)).toBe('Done once');
    expect(timesDoneLabel(6)).toBe('Done 6 times');
  });

  it('writes ordinals, teens included', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th',
    ]);
  });

  it('formats a run length, never as nothing', () => {
    expect(formatRunLength(null)).toBeNull();
    expect(formatRunLength(0)).toBeNull();
    expect(formatRunLength(20)).toBe('1 min');
    expect(formatRunLength(52 * 60)).toBe('52 min');
    expect(formatRunLength(65 * 60)).toBe('1 h 5 min');
    expect(formatRunLength(120 * 60)).toBe('2 h');
  });

  it('measures between two instants', () => {
    expect(secondsBetween('2026-12-04T10:00:00Z', '2026-12-04T10:52:00Z')).toBe(3120);
    expect(secondsBetween('2026-12-04T10:00:00Z', null)).toBeNull();
    expect(secondsBetween('2026-12-04T10:00:00Z', '2026-12-04T09:00:00Z')).toBeNull();
  });

  // The server counts a run once a set of it lands; the list says whether this one is in it.
  it('counts this run once, whether or not the list has it yet', () => {
    expect(nthTimeOf({ timesDone: 5, lastRunKey: 'older' }, 'now')).toBe(6);
    expect(nthTimeOf({ timesDone: 6, lastRunKey: 'now' }, 'now')).toBe(6);
    expect(nthTimeOf({ timesDone: 0, lastRunKey: null }, 'now')).toBe(1);
    // Older cached lists carry neither field.
    expect(nthTimeOf({}, 'now')).toBe(1);
    expect(nthTimeOf(undefined, 'now')).toBeNull();
  });

});

describe('groupByRoutine', () => {
  const push = { exerciseId: 1, routineName: 'Push Day' };
  const curl = { exerciseId: 2, routineName: null };
  const press = { exerciseId: 3, routineName: 'Push Day' };
  const plank = { exerciseId: 4, routineName: 'Core' };

  it('puts what was added after the routine, wherever in the workout it was logged', () => {
    const entries = [push, curl, press];
    expect(groupByRoutine({ routineName: 'Push Day', entries }, entries)).toEqual([
      { kind: 'routine', name: 'Push Day', entries: [push, press] },
      { kind: 'added', name: null, entries: [curl] },
    ]);
  });

  it('gives a second routine its own group', () => {
    const entries = [push, curl, plank];
    expect(groupByRoutine({ routineName: 'Push Day', entries }, entries).map((g) => g.name)).toEqual(['Push Day', 'Core', null]);
  });

  it('lists an exercise done in two routines under each, with the sets done in it', () => {
    const bench = { exerciseId: 1, routineName: 'Circuit', note: 'n', sets: ['a', 'b', 'c'] };
    const hold = { exerciseId: 4, routineName: 'Push Day', sets: ['p'] };
    const session = {
      routineName: 'Circuit',
      entries: [bench, hold],
      parts: [
        { exerciseId: 1, routineName: 'Circuit', sets: [0] },
        { exerciseId: 4, routineName: 'Push Day', sets: [0] },
        { exerciseId: 1, routineName: 'Push Day', sets: [1, 2] },
      ],
    };
    const shape = (entries) =>
      groupByRoutine(session, entries).map((g) => [g.name, g.entries.map((e) => [e.exerciseId, e.sets, e.again])]);
    expect(shape([bench, hold])).toEqual([
      ['Circuit', [[1, ['a'], false]]],
      ['Push Day', [[4, ['p'], false], [1, ['b', 'c'], true]]],
    ]);
    // A search still finds it under both.
    expect(shape([bench])).toEqual([
      ['Circuit', [[1, ['a'], false]]],
      ['Push Day', [[1, ['b', 'c'], true]]],
    ]);
  });

  // Nate, 2027-01-01: two weeks of a program in one workout read as one.
  it('gives each time a routine was done in one workout a group of its own', () => {
    const squat = { exerciseId: 1, routineName: 'Legs', sets: ['a', 'b', 'c', 'late'] };
    const plank4 = { exerciseId: 4, routineName: 'Legs', sets: ['p'] };
    const week = (n) => ({ id: 3, name: 'Strong', week: n });
    const session = {
      routineName: 'Legs', entries: [squat, plank4],
      runs: [
        { routineId: 9, routineName: 'Legs', program: week(1), parts: [{ exerciseId: 1, sets: [0] }] },
        { routineId: 9, routineName: 'Legs', program: week(1), parts: [{ exerciseId: 4, sets: [0] }] }, // carried on: still the first time
        { routineId: 9, routineName: 'Legs', program: week(2), parts: [{ exerciseId: 1, sets: [1, 2] }] },
      ],
    };
    const groups = groupByRoutine(session, session.entries);
    expect(groups.map((g) => [g.name, programOf(session, g).week, g.entries.map((e) => [e.exerciseId, e.sets, e.setAt, e.again])])).toEqual([
      ['Legs', 1, [[1, ['a'], [0], false], [4, ['p'], [0], false]]],
      ['Legs', 2, [[1, ['b', 'c', 'late'], [1, 2, 3], true]]],
    ]);
  });

  it('still says an exercise was added when a search leaves only that one', () => {
    expect(groupByRoutine({ routineName: 'Push Day', entries: [push, curl] }, [curl])).toEqual([
      { kind: 'added', name: null, entries: [curl] },
    ]);
  });

  it('is one unlabelled list for a workout with no routine', () => {
    expect(groupByRoutine({ routineName: null, entries: [curl] }, [curl])).toEqual([{ kind: 'plain', name: null, entries: [curl] }]);
  });

  it('does not put exercises under a routine none of them was in, though it was started', () => {
    expect(groupByRoutine({ routineName: 'Push Day', entries: [curl] }, [curl])).toEqual([{ kind: 'plain', name: null, entries: [curl] }]);
  });

  it("is one list under the routine's name when nothing says which exercises were in it", () => {
    // History cached by an older build.
    const entries = [{ exerciseId: 1 }, { exerciseId: 2 }];
    expect(groupByRoutine({ routineName: 'Push Day', entries }, entries)).toEqual([{ kind: 'plain', name: 'Push Day', entries }]);
    expect(groupByRoutine({ routineName: 'Push Day' }, [])).toEqual([]);
  });
});

describe('programOf', () => {
  const program = { id: 3, name: 'Dumbbells at Home', week: 4 };
  const session = { runs: [{ routineName: 'Core' }, { routineName: 'Full Body A', program }] };

  it('is the program the group’s own routine was done in, and nothing for the rest', () => {
    expect(programOf(session, { kind: 'routine', name: 'Full Body A' })).toEqual(program);
    expect(programOf(session, { kind: 'routine', name: 'Core' })).toBeNull();
    expect(programOf(session, { kind: 'added', name: null })).toBeNull();
    // Older cached months carry no runs.
    expect(programOf({}, { kind: 'routine', name: 'Core' })).toBeNull();
  });
});
