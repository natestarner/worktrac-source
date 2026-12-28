import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { deleteSet, editSet, logLiveSet } from '../api/sets';
import { LOG_SET_MUTATION_KEY, registerOfflineMutationDefaults } from './queryClient';
import { clearSetIdMap } from './setIdMap';
import { takeWatchEdits, takeWatchSets, watchTempId, withSavedSets } from './watchSets';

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
  editSet.mockResolvedValue(null);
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

it('keeps one from the routine’s warm-up a warm-up, on this screen and when it is sent', async () => {
  takeWatchSets(client, [set({ warmup: true }), set({ key: 'k2', loggedAt: T + 60000 })]);
  expect(queued().map((m) => m.state.variables.warmup)).toEqual([true, undefined]);
  await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalledTimes(2));
  expect(logLiveSet.mock.calls.map(([, body]) => body.warmup)).toEqual([true, undefined]);
});

it('says where the Watch was at the tap, and nothing for a set an older Watch app kept', async () => {
  takeWatchSets(client, [set({ timeZone: 'Asia/Tokyo' }), set({ key: 'k2', loggedAt: T + 60000 })]);
  await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalledTimes(2));
  expect(logLiveSet.mock.calls[0][1].timeZone).toBe('Asia/Tokyo');
  expect(logLiveSet.mock.calls[1][1]).not.toHaveProperty('timeZone');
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

it('a set corrected on the Watch before anything was sent is simply logged with the new numbers', async () => {
  takeWatchSets(client, [set({ weight: 140, edited: true })]);
  await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalledWith(7, expect.objectContaining({ weight: 140 })));
  expect(editSet).not.toHaveBeenCalled();
});

it('one already queued, sent or saved is corrected behind its create', async () => {
  onlineManager.setOnline(false);
  takeWatchSets(client, [set()]);
  takeWatchSets(client, [set({ weight: 140, edited: true, sent: true })]);
  expect(queued()[0].state.variables.weight).toBe(140); // what the screens show meanwhile
  onlineManager.setOnline(true);
  await vi.waitFor(() => expect(editSet).toHaveBeenCalledWith(201, { weight: 140, reps: 5, durationSeconds: null }));
  takeWatchSets(client, [set({ key: 'k9', weight: 150, edited: true, sent: true, savedId: 90, sessionId: 101 })]);
  await vi.waitFor(() => expect(editSet).toHaveBeenCalledWith(90, { weight: 150, reps: 5, durationSeconds: null }));
  expect(logLiveSet).toHaveBeenCalledTimes(1);
});

it('a set logged on the iPhone is corrected or deleted by its id, unless native already did', async () => {
  const change = (over) => ({ key: `edit:${over.setId}`, personId: 7, exerciseId: 1, exerciseName: 'Squat', weight: 85, reps: 9, deleted: false, done: false, at: T, ...over });
  expect(takeWatchEdits(client, [change({ setId: 70 }), change({ setId: 71, deleted: true }), change({ setId: 72, done: true })])).toEqual(['edit:70', 'edit:71', 'edit:72']);
  await vi.waitFor(() => expect(deleteSet).toHaveBeenCalledWith(71));
  expect(editSet.mock.calls).toEqual([[70, { weight: 85, reps: 9, durationSeconds: null }]]);
});

it('gives the live workout’s saved sets their ids and times, which History doesn’t have', () => {
  const row = { id: 70, weight: 95, createdAt: '2026-12-24T12:00:00Z' };
  const queued = { id: 'optimistic-q', weight: 95, loggedAt: '2026-12-24T12:03:00.000Z', optimistic: true };
  const again = { id: 'optimistic-k', weight: 95, loggedAt: '2026-12-24T12:00:00.000Z', optimistic: true };
  const saved = new Map([[1, { rows: [row], at: 10 }]]);
  const sets = (list, historyAt) => withSavedSets([{ exerciseId: 1, sets: list }], saved, historyAt)[0].sets;
  expect(sets([{ weight: 95 }, queued], 20)).toEqual([row, queued]);
  expect(sets([again])).toEqual([row]); // saved by native while this page still had it queued
  expect(sets([{ weight: 95 }, { weight: 100 }], 5)).toEqual([row]); // deleted here since
  expect(sets([{ weight: 95 }, { weight: 100 }], 20)).toHaveLength(2); // read before the second was saved
  expect(sets([{ weight: 100 }], 20)).toEqual([{ weight: 100 }]); // corrected on another device since
  expect(withSavedSets([{ exerciseId: 2, sets: [{ weight: 5 }] }], saved)[0].sets).toEqual([{ weight: 5 }]);
});
