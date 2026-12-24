import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { deleteSet, logLiveSet } from '../api/sets';
import { LOG_SET_MUTATION_KEY, registerOfflineMutationDefaults } from './queryClient';
import { clearSetIdMap } from './setIdMap';
import { takeWatchSets, watchTempId } from './watchSets';

vi.mock('../api/sets', () => ({ logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), editSet: vi.fn(), deleteSet: vi.fn() }));

const T = Date.parse('2026-12-24T12:00:00.000Z');
const set = (over = {}) => ({
  key: 'k1', personId: 7, exerciseId: 1, exerciseName: 'Squat', unit: 'lb', weight: 135, reps: 5, durationSeconds: null,
  loggedAt: T, routineRun: { key: 'run', routineId: 3, stepId: 9 }, sent: false, savedId: null, undone: false, ...over,
});
let client;
const queued = () => client.getMutationCache().getAll().filter((m) => m.options.mutationKey[0] === LOG_SET_MUTATION_KEY[0]);
const live = () => client.getQueryData(queryKeys.liveSession(7));

beforeEach(() => {
  vi.clearAllMocks();
  clearSetIdMap();
  client = new QueryClient();
  registerOfflineMutationDefaults(client, { retry: false });
  let id = 200;
  logLiveSet.mockImplementation(async () => ({ session: { id: 101, endedAt: null }, set: { id: (id += 1) } }));
  deleteSet.mockResolvedValue(null);
  onlineManager.setOnline(true);
});
afterEach(() => onlineManager.setOnline(true));

it('queues a set the server has not confirmed under the key made at the tap, in the order they were logged', async () => {
  expect(takeWatchSets(client, [set({ key: 'k2', loggedAt: T + 60000 }), set()])).toEqual(['k1', 'k2']);
  await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalledTimes(2));
  expect(logLiveSet.mock.calls.map(([, body]) => body.idempotencyKey)).toEqual(['k1', 'k2']);
  expect(logLiveSet).toHaveBeenNthCalledWith(1, 7, expect.objectContaining({
    exerciseId: 1, weight: 135, reps: 5, clientLoggedAt: '2026-12-24T12:00:00.000Z',
    routineRun: { key: 'run', routineId: 3, stepId: 9 },
  }));
});

it('waits in the queue like any other set with no signal, and shows the workout as started', () => {
  onlineManager.setOnline(false);
  takeWatchSets(client, [set()]);
  expect(queued()[0].state.isPaused).toBe(true);
  expect(live()).toEqual({ id: null, startedAt: '2026-12-24T12:00:00.000Z' });
  expect(logLiveSet).not.toHaveBeenCalled();
});

it('never queues a confirmed set again: deleted on another device since, it would come back', () => {
  client.setQueryData(queryKeys.sessionSets(101, 1), []);
  expect(takeWatchSets(client, [set({ sent: true, savedId: 55, sessionId: 101 })])).toEqual(['k1']);
  expect(queued()).toHaveLength(0);
  expect(client.getQueryState(queryKeys.sessionSets(101, 1)).isInvalidated).toBe(true);
});

it('takes a set once, however often native offers it', async () => {
  takeWatchSets(client, [set()]);
  takeWatchSets(client, [set()]);
  await vi.waitFor(() => expect(queued()[0].state.status).toBe('success'));
  client.getMutationCache().clear(); // a relaunch: only the id map remembers
  expect(takeWatchSets(client, [set()])).toEqual(['k1']);
  expect(logLiveSet).toHaveBeenCalledTimes(1);
});

it('one set that cannot be taken stays with native, and the rest go through', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  onlineManager.setOnline(false);
  expect(takeWatchSets(client, [set({ loggedAt: NaN }), set({ key: 'k2' })])).toEqual(['k2']);
});

it('Undo: a set that never left the phone leaves no trace', () => {
  expect(takeWatchSets(client, [set({ undone: true })])).toEqual(['k1']);
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(live()).toBeUndefined();
});

it('Undo: a set that may have reached the server is saved, then deleted', async () => {
  takeWatchSets(client, [set({ undone: true, sent: true })]);
  await vi.waitFor(() => expect(deleteSet).toHaveBeenCalledWith(201));
  expect(queued()[0].state.variables.tempId).toBe(watchTempId('k1'));
  expect(live()?.id ?? null).not.toBe(null);
});

it('Undo: a confirmed set is deleted by its id, unless native already did', async () => {
  takeWatchSets(client, [set({ undone: true, savedId: 55, sessionId: 101 }), set({ key: 'k2', undone: true, savedId: 56, deleted: true })]);
  await vi.waitFor(() => expect(deleteSet).toHaveBeenCalledTimes(1));
  expect(deleteSet).toHaveBeenCalledWith(55);
});
