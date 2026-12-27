import { beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { finishProgramWorkout, goToWeek, markSlot, runSlot } from './programEntries';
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
