import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { finishProgramWorkout, goToWeek, markSlot, nextWorkoutAs, runSlot } from './programEntries';
import { dispatchDurableWrite } from './queryClient';

vi.mock('./queryClient', () => ({ dispatchDurableWrite: vi.fn(), PROGRAM_ENTRY_MUTATION_KEY: ['programEntry'] }));

const slot = { lap: 2, week: 1, workout: { id: 11, name: 'Legs' } };
const sent = () => dispatchDurableWrite.mock.calls.at(-1)[2];
let client;
beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
});

it('sends each thing done as its own fact, with its own key', () => {
  markSlot(client, { personId: 7, programId: 3, slot, kind: 'SKIPPED' });
  const first = sent();
  expect(first).toMatchObject({ personId: 7, programId: 3, kind: 'SKIPPED', lap: 2, week: 1, workoutId: 11, routineName: 'Legs' });
  goToWeek(client, { personId: 7, programId: 3, lap: 1, week: 2 });
  expect(sent()).toMatchObject({ kind: 'GO_TO', lap: 1, week: 2, workoutId: null });
  expect(sent().key).not.toBe(first.key);
});

it('names a finished workout by its run, so ending it twice counts once', () => {
  const run = { key: 'run-1', routineName: 'Legs', program: runSlot(3, slot) };
  finishProgramWorkout(client, '7', run, '2026-12-27T10:00:00.000Z');
  expect(sent()).toEqual({
    personId: 7, programId: 3, kind: 'DONE', lap: 2, week: 1, workoutId: 11, routineName: 'Legs',
    key: 'run-1', happenedAt: '2026-12-27T10:00:00.000Z',
  });
});

it('is never dated before what is already there, whatever this device’s clock says', () => {
  client.setQueryData(queryKeys.programs(7), [{ id: 3, mine: { entries: [{ key: 'a', happenedAt: '2026-12-27T11:00:00.000Z' }] } }]);
  finishProgramWorkout(client, 7, { key: 'b', program: runSlot(3, slot) }, '2026-12-27T10:00:00.000Z');
  expect(sent().happenedAt).toBe('2026-12-27T11:00:00.001Z');
});

describe('the program workout a routine counts as', () => {
  const workouts = [{ id: 11, week: 1, routineId: 4 }, { id: 12, week: 1, routineId: 5 }, { id: 13, week: 2, routineId: 4 }];
  const doing = (entries = [], mine = {}) => [{ id: 3, timesAround: 1, workouts, mine: { startedAt: '2026-12-20T10:00:00Z', entries, ...mine } }];
  const done = (workoutId) => ({ key: `d${workoutId}`, kind: 'DONE', lap: 1, week: 1, workoutId, happenedAt: `2026-12-21T10:00:${workoutId}Z` });
  const as = (routineId) => nextWorkoutAs(client, 7, routineId);

  // Only what is next, never a later one in its place (docs/architecture/programs.md).
  it('is their next one, only when this routine is it', () => {
    client.setQueryData(queryKeys.programs(7), doing());
    expect(as(4)).toEqual({ programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 11 });
    expect(as(5)).toBeNull();
    client.setQueryData(queryKeys.programs(7), doing([done(11)]));
    expect(as(4)).toBeNull();
    client.setQueryData(queryKeys.programs(7), doing([done(11), done(12)]));
    expect(as(4)).toEqual({ programId: 3, lap: 1, week: 2, weekNumber: 2, workoutId: 13 });
  });

  // Nate, 2026-12-30: a program always has its own copy. The one on their list that it was made from is the same workout.
  it('is their next one when it was started from the routine it is a copy of', () => {
    client.setQueryData(queryKeys.programs(7), doing());
    client.setQueryData(queryKeys.routines(7), [{ id: 4, programId: 3, listedRoutineId: 40 }, { id: 40, programId: null }]);
    expect(as(40)).toMatchObject({ workoutId: 11 });
    expect(as(41)).toBeNull();
  });

  it('is none without a program under way', () => {
    expect(as(4)).toBeNull();
    client.setQueryData(queryKeys.programs(7), doing([], { endedAt: '2026-12-22T10:00:00Z' }));
    expect(as(4)).toBeNull();
    client.setQueryData(queryKeys.programs(7), [{ ...doing()[0], mine: null }]);
    expect(as(4)).toBeNull();
  });

  it('knows what is still waiting to sync', () => {
    client.setQueryData(queryKeys.programs(7), doing());
    client.getMutationCache().build(client, { mutationKey: ['programEntry'] }, { status: 'pending', isPaused: true, variables: { ...done(11), personId: 7, programId: 3 } });
    expect(as(4)).toBeNull();
    expect(as(5)).toMatchObject({ workoutId: 12 });
  });

  // Nate, 2027-01-01: somebody who started the program but missed a workout still gets the one done together.
  describe('done with somebody else who started it from the program', () => {
    const started = (workoutId, over) => ({ programId: 3, lap: 1, week: 1, workoutId, ...over });
    const together = (routineId, slot) => nextWorkoutAs(client, 7, routineId, slot)?.workoutId ?? null;
    const entry = (kind, workoutId, over) => ({ ...done(workoutId), key: `${kind}${workoutId}`, kind, ...over });

    it('counts though they missed the one before, which stays next', () => {
      client.setQueryData(queryKeys.programs(7), doing());
      expect(nextWorkoutAs(client, 7, 5, started(12))).toEqual({ programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 12 });
      expect(as(4)).toMatchObject({ workoutId: 11 });
      expect(together(5, null)).toBeNull();
    });

    it('is their first one of it not done yet, never one later than the other’s', () => {
      client.setQueryData(queryKeys.programs(7), doing([done(12)]));
      expect(together(4, started(13, { week: 2 }))).toBe(11);
      client.setQueryData(queryKeys.programs(7), doing([done(11)]));
      expect(together(4, started(13, { week: 2 }))).toBe(13);
      expect(together(4, started(11))).toBeNull();
    });

    it('is not one in a week they jumped over, but is the same one they had skipped', () => {
      client.setQueryData(queryKeys.programs(7), doing([entry('GO_TO', null, { week: 2 })]));
      expect(together(5, started(12))).toBeNull();
      client.setQueryData(queryKeys.programs(7), doing([entry('SKIPPED', 12)]));
      expect(together(5, started(12))).toBe(12);
    });

    it('is nothing in another program, or for somebody who hasn’t started it or has stopped', () => {
      client.setQueryData(queryKeys.programs(7), doing());
      expect(together(5, started(12, { programId: 4 }))).toBeNull();
      client.setQueryData(queryKeys.programs(7), [{ ...doing()[0], mine: null }]);
      expect(together(5, started(12))).toBeNull();
      client.setQueryData(queryKeys.programs(7), doing([], { endedAt: '2026-12-22T10:00:00Z' }));
      expect(together(5, started(12))).toBeNull();
    });
  });
});
