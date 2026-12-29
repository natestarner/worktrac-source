// The ways a queued write was lost, repeated or shown wrongly, found by the offline review of 2026-12-27.
import 'fake-indexeddb/auto';
import { clear, get } from 'idb-keyval';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __resetOutboxScopeForTests, attachOutboxPersistence, awaitNextLoginsOutbox, awaitOutboxRestore, restoreOutbox, setOutboxScope } from './outboxPersistence';
import * as queue from './queryClient';
import { patchPendingLogSetDisplay, withQueuedChanges } from './offlineSetEdits';
import { setAuthToken } from '../api/client';
import { editSet, logLiveSet } from '../api/sets';
import { endWorkout } from '../api/sessions';

vi.mock('../api/sets', () => ({ logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), editSet: vi.fn(), deleteSet: vi.fn(), listSessionSets: vi.fn() }));
vi.mock('../api/sessions', () => ({ endWorkout: vi.fn(), getHistory: vi.fn(() => new Promise(() => {})), startWorkout: vi.fn() }));

const ALEX = { accountId: '1', userId: 'alex' };
const SAM = { accountId: '1', userId: 'sam' };
const refused = (status) => Object.assign(new Error('refused'), { status });
const settle = (ms = 20) => new Promise((resolve) => { setTimeout(resolve, ms); });
const names = (mutations) => (mutations ?? []).map((m) => m.state.variables.tempId ?? m.mutationKey?.[0]);
const onDisk = async (login) => names((await get(`worktrac-outbox:${login.accountId}:${login.userId}`))?.mutations);
const held = (client) => names(client.getMutationCache().getAll());
const stops = [];

function openPage(login) {
  __resetOutboxScopeForTests();
  setOutboxScope(login);
  const client = new QueryClient();
  queue.registerOfflineMutationDefaults(client);
  const stop = attachOutboxPersistence(client);
  stops.push(stop);
  return { client, stop };
}
const log = (client, name) => queue.dispatchDurableWrite(client, queue.LOG_SET_MUTATION_KEY, {
  mode: 'live', personId: 1, exerciseId: 5, weight: 100, reps: 5, tempId: name, idempotencyKey: name,
});
async function leaveQueued(login, sets) {
  const { client, stop } = openPage(login);
  sets.forEach((name) => log(client, name));
  await settle();
  stop();
}

beforeEach(async () => {
  await clear();
  vi.clearAllMocks();
  setAuthToken('token');
  onlineManager.setOnline(false);
});
afterEach(() => {
  vi.useRealTimers();
  stops.splice(0).forEach((stop) => stop());
  __resetOutboxScopeForTests();
  onlineManager.setOnline(true);
  setAuthToken(null);
});

it('never saves a part of the queue while putting it back, when Huddle can be closed at any moment', async () => {
  await leaveQueued(ALEX, ['a1', 'a2', 'a3']);
  const saved = [];
  const { put: realPut } = IDBObjectStore.prototype;
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function record(value, key) {
    if (String(key).startsWith('worktrac-outbox:')) saved.push(value.mutations.length);
    return realPut.call(this, value, key);
  });
  const del = vi.spyOn(IDBObjectStore.prototype, 'delete');
  const { client } = openPage(ALEX);
  await restoreOutbox(client);
  await settle();
  const deleted = del.mock.calls.length;
  put.mockRestore();
  del.mockRestore();
  expect(new Set(saved)).toEqual(new Set([3]));
  expect(deleted).toBe(0);
});

it('keeps both queues when one login takes over from another with several sets waiting each', async () => {
  await leaveQueued(SAM, ['s1', 's2']);
  await leaveQueued(ALEX, ['a1', 'a2']);
  const { client } = openPage(ALEX);
  await restoreOutbox(client);
  // As AuthContext's adoptOutboxScope does it.
  setOutboxScope(SAM);
  awaitNextLoginsOutbox();
  queue.clearOutboxMutations(client);
  await restoreOutbox(client);
  await settle();
  expect(held(client)).toEqual(['s1', 's2']);
  expect(await onDisk(SAM)).toEqual(['s1', 's2']);
  expect(await onDisk(ALEX)).toEqual(['a1', 'a2']);
});

it('brings the queue back once, however often it is asked for', async () => {
  await leaveQueued(ALEX, ['a1', 'a2']);
  const { client } = openPage(ALEX);
  await Promise.all([restoreOutbox(client), restoreOutbox(client)]);
  await restoreOutbox(client);
  expect(held(client)).toEqual(['a1', 'a2']);
});

it('keeps a refused write until it lands or somebody discards it', async () => {
  await leaveQueued(ALEX, ['a1']);
  logLiveSet.mockRejectedValue(refused(401));
  const { client } = openPage(ALEX);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const opening = restoreOutbox(client);
  await vi.advanceTimersByTimeAsync(300);
  await opening;
  onlineManager.setOnline(true);
  client.resumePausedMutations();
  await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000);
  expect(logLiveSet).toHaveBeenCalled();
  vi.useRealTimers();
  await settle();
  expect(await onDisk(ALEX)).toEqual(['a1']);
});

it('sends nothing more for a write taken out of the queue', async () => {
  onlineManager.setOnline(true);
  logLiveSet.mockRejectedValue(refused(503));
  const { client } = openPage(ALEX);
  vi.useFakeTimers();
  log(client, 'a1');
  await vi.advanceTimersByTimeAsync(10);
  expect(logLiveSet).toHaveBeenCalledTimes(1);
  queue.clearOutboxMutations(client); // somebody else signs in, or it is discarded
  await vi.advanceTimersByTimeAsync(60000);
  expect(logLiveSet).toHaveBeenCalledTimes(1);
});

it('stops a write whose set was corrected while it waited, too', async () => {
  onlineManager.setOnline(true);
  logLiveSet.mockRejectedValue(refused(503));
  const { client } = openPage(ALEX);
  vi.useFakeTimers();
  log(client, 'a1');
  await vi.advanceTimersByTimeAsync(10);
  patchPendingLogSetDisplay(client, 'a1', { weight: 105 });
  queue.clearOutboxMutations(client);
  await vi.advanceTimersByTimeAsync(60000);
  expect(logLiveSet).toHaveBeenCalledTimes(1);
});

// Both had a set numbered 1, and both were still being tried when the other took over.
it('sends each login’s set when that login is back, and only then', async () => {
  localStorage.clear();
  await leaveQueued(SAM, ['s1']);
  localStorage.clear();
  onlineManager.setOnline(true);
  logLiveSet.mockRejectedValue(refused(503));
  const { client } = openPage(ALEX);
  await restoreOutbox(client);
  log(client, 'a1');
  await settle();
  const takeOver = async (login) => {
    setOutboxScope(login);
    awaitNextLoginsOutbox();
    queue.clearOutboxMutations(client);
    await restoreOutbox(client);
    client.resumePausedMutations();
    await settle();
  };
  const sent = () => logLiveSet.mock.calls.map(([, body]) => body.idempotencyKey);
  const seqs = client.getMutationCache().getAll().map((m) => m.state.variables.enqueueSeq);

  logLiveSet.mockClear();
  await takeOver(SAM);
  seqs.push(...client.getMutationCache().getAll().map((m) => m.state.variables.enqueueSeq));
  await settle(1300); // past the first retry
  expect(new Set(sent())).toEqual(new Set(['s1']));

  logLiveSet.mockClear();
  await takeOver(ALEX);
  await settle(1300);
  expect(new Set(sent())).toEqual(new Set(['a1']));
  expect(seqs[0]).toBe(seqs[1]);
});

it('sends a refused write and the ones after it one at a time, in order', async () => {
  onlineManager.setOnline(true);
  logLiveSet.mockRejectedValueOnce(refused(403));
  queue.enqueueOutboxWrite(queue.LOG_SET_MUTATION_KEY, { mode: 'live', personId: 1, exerciseId: 5, weight: 1, reps: 1, tempId: 'f1' });
  await settle();
  onlineManager.setOnline(false);
  queue.enqueueOutboxWrite(queue.END_WORKOUT_MUTATION_KEY, { personId: 1, endedAt: '2026-01-01T01:00:00Z' });
  await settle();
  const sent = [];
  let land;
  logLiveSet.mockImplementation(() => { sent.push('set'); return new Promise((resolve) => { land = resolve; }); });
  endWorkout.mockImplementation(async () => { sent.push('end'); });
  onlineManager.setOnline(true);
  queue.flushOutbox();
  await settle();
  expect(sent).toEqual(['set']);
  land({});
  await settle();
  expect(sent).toEqual(['set', 'end']);
  queue.clearOutboxMutations();
});

it('shows the server’s rows with the corrections and deletes still waiting', () => {
  const { client } = openPage(ALEX);
  editSet.mockResolvedValue({});
  const change = (key, vars) => queue.dispatchDurableWrite(client, key, { personId: 1, exerciseId: 5, sessionId: 9, ...vars });
  change(queue.EDIT_SET_MUTATION_KEY, { setId: 1, weight: 107.5, reps: 8, durationSeconds: null });
  change(queue.EDIT_SET_MUTATION_KEY, { setId: 1, weight: 108, reps: 9, durationSeconds: null });
  change(queue.EDIT_SET_MUTATION_KEY, { setId: 3, weight: 0, durationSeconds: 60, distance: 0, distanceUnit: 'mi' });
  change(queue.DELETE_SET_MUTATION_KEY, { setId: 2 });
  const rows = [{ id: 1, weight: 100, reps: 5, unit: 'lb' }, { id: 2, weight: 1, reps: 1 }, { id: 3, weight: 0, distance: 1, distanceUnit: 'mi' }, { id: 4, weight: 4, reps: 4 }];
  expect(withQueuedChanges(client, rows)).toEqual([
    { id: 1, weight: 108, reps: 9, durationSeconds: null, unit: 'lb' },
    { id: 3, weight: 0, durationSeconds: 60, distance: null, distanceUnit: null },
    { id: 4, weight: 4, reps: 4 },
  ]);
});

it('lists a set once, corrected, when the server has it and the phone is still waiting to hear so', async () => {
  const { client } = openPage(ALEX);
  const at = '2026-12-27T10:00:00.123Z';
  queue.dispatchDurableWrite(client, queue.LOG_SET_MUTATION_KEY, {
    mode: 'live', personId: 1, exerciseId: 5, weight: 100, reps: 5, tempId: 'temp-a', idempotencyKey: 'a', clientLoggedAt: at,
  });
  queue.dispatchDurableWrite(client, queue.EDIT_SET_MUTATION_KEY, { setId: 'temp-a', personId: 1, exerciseId: 5, weight: 105, reps: 6 });
  await settle();
  const row = { exerciseId: 5, weight: 100, reps: 5 };
  expect(withQueuedChanges(client, [{ ...row, id: 8, createdAt: '2026-12-27T09:58:00Z' }, { ...row, id: 9, createdAt: '2026-12-27T10:00:00.123000Z' }])).toEqual([
    { ...row, id: 8, createdAt: '2026-12-27T09:58:00Z' },
    { ...row, id: 9, createdAt: '2026-12-27T10:00:00.123000Z', tempId: 'temp-a', weight: 105, reps: 6 },
  ]);
});

it('keeps showing a correction when the set it corrects is confirmed first', async () => {
  const { client } = openPage(ALEX);
  logLiveSet.mockResolvedValue({ session: { id: 3, endedAt: null }, set: { id: 9, exerciseId: 5, weight: 100, reps: 5 } });
  editSet.mockReturnValue(new Promise(() => {}));
  log(client, 'temp-a');
  queue.dispatchDurableWrite(client, queue.EDIT_SET_MUTATION_KEY, { setId: 'temp-a', personId: 1, exerciseId: 5, weight: 105, reps: 6 });
  onlineManager.setOnline(true);
  client.resumePausedMutations();
  await vi.waitFor(() => expect(editSet).toHaveBeenCalled());
  expect(client.getQueryData(['session-sets', 3, 5])).toMatchObject([{ id: 9, tempId: 'temp-a', weight: 105, reps: 6 }]);
});

// Its save had reached the server, the answer was lost, and the list came back with it: deleted from there, the
// delete names the server's own id. The save's second answer then put an empty row in the list, and the screen
// went down with it.
it('leaves a deleted set out when the answer to its save comes after', async () => {
  const { client } = openPage(ALEX);
  const at = '2026-12-27T10:00:00.123Z';
  const row = { id: 9, exerciseId: 5, weight: 100, reps: 5, createdAt: at };
  logLiveSet.mockResolvedValue({ session: { id: 3, endedAt: null }, set: row });
  client.setQueryData(['session-sets', 3, 5], []);
  queue.dispatchDurableWrite(client, queue.LOG_SET_MUTATION_KEY, {
    mode: 'live', personId: 1, exerciseId: 5, weight: 100, reps: 5, tempId: 'temp-a', idempotencyKey: 'a', clientLoggedAt: at,
  });
  queue.dispatchDurableWrite(client, queue.DELETE_SET_MUTATION_KEY, { setId: 9, personId: 1, exerciseId: 5, sessionId: 3 });
  onlineManager.setOnline(true);
  client.resumePausedMutations();
  await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalled());
  await settle();
  expect(client.getQueryData(['session-sets', 3, 5])).toEqual([]);
});

it('keeps a stored set whose number in the queue was given out again, because the counter was cleared', async () => {
  localStorage.removeItem('worktrac-outbox-seq');
  await leaveQueued(ALEX, ['old']);
  localStorage.removeItem('worktrac-outbox-seq');
  const { client } = openPage(ALEX);
  awaitOutboxRestore();
  log(client, 'new');
  await restoreOutbox(client);
  await settle();
  expect(held(client).sort()).toEqual(['new', 'old']);
  expect((await onDisk(ALEX)).sort()).toEqual(['new', 'old']);
  await restoreOutbox(client); // and still never the same one twice
  expect(held(client)).toHaveLength(2);
});

it('has everything a review saved on the phone in one save, however much it was', async () => {
  const { client } = openPage(ALEX);
  const sets = Array.from({ length: 40 }, (_, i) => `s${i}`);
  const saved = [];
  const { put: realPut } = IDBObjectStore.prototype;
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function record(value, key) {
    if (String(key).startsWith('worktrac-outbox:')) saved.push(names(value.mutations));
    return realPut.call(this, value, key);
  });
  sets.forEach((name) => log(client, name));
  await vi.waitFor(async () => expect(await onDisk(ALEX)).toEqual(sets));
  await settle();
  put.mockRestore();
  expect(saved[0]).toEqual(sets);
  expect(saved.length).toBeLessThan(5);
});

it('saves the newest queue at once when the page is going away, without waiting for a save under way', async () => {
  const { client } = openPage(ALEX);
  log(client, 'one');
  await settle(0);
  log(client, 'two');
  window.dispatchEvent(new Event('pagehide'));
  await settle();
  expect(await onDisk(ALEX)).toEqual(['one', 'two']);
});
