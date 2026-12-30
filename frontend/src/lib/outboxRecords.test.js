// Each waiting write in a record of its own: nothing but the server having it, or a person taking it back,
// ever removes one (docs/architecture/offline-reference.md, "The durable outbox").
import 'fake-indexeddb/auto';
import { clear, entries, get, set } from 'idb-keyval';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetOutboxScopeForTests, attachOutboxPersistence, keepUnderThisLogin, restoreOutbox, setOutboxScope,
  takeBack, takeBackEverything,
} from './outboxPersistence';
import { LOG_SET_MUTATION_KEY, clearOutboxMutations, dispatchDurableWrite, registerOfflineMutationDefaults } from './queryClient';
import { patchPendingLogSetDisplay } from './offlineSetEdits';
import { setAuthToken } from '../api/client';
import { logLiveSet } from '../api/sets';
import { leaveOlderList, savedWrites } from '../test/savedQueue';

vi.mock('../api/sets', () => ({ logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), editSet: vi.fn(), deleteSet: vi.fn(), listSessionSets: vi.fn() }));

const ALEX = { accountId: '1', userId: 'alex' };
const SAM = { accountId: '1', userId: 'sam' };
const OLDER = 'worktrac-outbox:1:alex';
const settle = (ms = 30) => new Promise((resolve) => { setTimeout(resolve, ms); });
const names = (writes) => writes.map((m) => m.state.variables.tempId);
const onDisk = async (login = ALEX) => names(await savedWrites(login));
const held = (client) => names(client.getMutationCache().getAll());
const sent = () => logLiveSet.mock.calls.map(([, body]) => body.idempotencyKey);
const landed = { isPR: false, best: null, session: { id: 101 }, set: { id: 201 } };
const stops = [];

function openPage(login = ALEX) {
  setOutboxScope(login);
  const client = new QueryClient();
  registerOfflineMutationDefaults(client);
  stops.push(attachOutboxPersistence(client));
  return client;
}
// Another page: nothing of it is left but what is on disk.
function close() {
  stops.splice(0).forEach((stop) => stop());
  __resetOutboxScopeForTests();
}
const log = (client, name) => dispatchDurableWrite(client, LOG_SET_MUTATION_KEY, {
  mode: 'live', personId: 1, exerciseId: 5, weight: 100, reps: 5, tempId: name, idempotencyKey: name,
});
const find = (client, name) => client.getMutationCache().getAll().filter((m) => m.state.variables.tempId === name);
async function reopen(login = ALEX) {
  await settle();
  close();
  const client = openPage(login);
  await restoreOutbox(client);
  return client;
}
// The way a build up to 2.5 left its queue.
async function leftByOlderBuild(sets, key = OLDER) {
  const client = new QueryClient();
  registerOfflineMutationDefaults(client);
  sets.forEach((name) => log(client, name));
  await leaveOlderList(client, key);
}
// Storage that fails: `when` is asked about every record put.
function failPuts(when) {
  const { put } = IDBObjectStore.prototype;
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function maybe(value, key) {
    if (when(String(key), value)) throw new DOMException('full', 'QuotaExceededError');
    return put.call(this, value, key);
  });
}

beforeEach(async () => {
  await clear();
  localStorage.clear();
  vi.clearAllMocks();
  logLiveSet.mockResolvedValue(landed);
  setAuthToken('token');
  onlineManager.setOnline(false);
});
afterEach(() => {
  vi.restoreAllMocks();
  close();
  onlineManager.setOnline(true);
  setAuthToken(null);
});

it('sends writes made in the same instant in the order they were made', async () => {
  const page = openPage();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1800000000000);
  const all = Array.from({ length: 12 }, (_, i) => `a${i}`);
  all.forEach((name) => dispatchDurableWrite(page, LOG_SET_MUTATION_KEY, {
    mode: 'live', personId: 1, exerciseId: 5, weight: 100, reps: 5, tempId: name, idempotencyKey: name, enqueueSeq: 1,
  }));
  now.mockRestore();
  expect(held(await reopen())).toEqual(all);
});

describe('two tabs', () => {
  it('keeps the sets of both, logged with no signal, when both are closed', async () => {
    const one = openPage();
    const two = openPage();
    log(one, 'one-1');
    log(two, 'two-1');
    log(one, 'one-2');
    log(two, 'two-2');
    const client = await reopen();
    expect(held(client).sort()).toEqual(['one-1', 'one-2', 'two-1', 'two-2']);
  });

  it('leaves the other one’s sets waiting when its own are saved, discarded or signed out of', async () => {
    const one = openPage();
    const two = openPage();
    log(two, 'two-1');
    log(one, 'one-1');
    await settle();
    takeBackEverything(one);
    await settle();
    expect(await onDisk()).toEqual(['two-1']);
  });
});

describe('a write taken back', () => {
  it('is not there the next time, and the others are', async () => {
    const page = openPage();
    ['a1', 'a2', 'a3'].forEach((name) => log(page, name));
    await settle();
    takeBack(page, find(page, 'a2'));
    expect(held(page)).toEqual(['a1', 'a3']);
    expect(held(await reopen())).toEqual(['a1', 'a3']);
  });

  it('is not there either when it was taken back before it had been saved', async () => {
    const page = openPage();
    log(page, 'a1');
    takeBackEverything(page);
    expect(held(await reopen())).toEqual([]);
  });

  it('does not come back from an attempt that fails afterwards', async () => {
    onlineManager.setOnline(true);
    let refuse;
    logLiveSet.mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
    const page = openPage();
    log(page, 'a1');
    await vi.waitFor(() => expect(refuse).toBeDefined());
    takeBackEverything(page);
    refuse(Object.assign(new Error('refused'), { status: 503 }));
    expect(held(await reopen())).toEqual([]);
  });

  it('does not come back from a restore that had already read it', async () => {
    log(openPage(), 'a1');
    const client = await reopen();
    const { get: read } = IDBObjectStore.prototype;
    const reads = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function then(key) {
      const request = read.call(this, key);
      if (String(key).startsWith('worktrac-write:')) request.addEventListener('success', () => takeBackEverything(client));
      return request;
    });
    await restoreOutbox(client);
    expect(reads).toHaveBeenCalled();
    reads.mockRestore();
    expect(held(client)).toEqual([]);
    expect(held(await reopen())).toEqual([]);
  });

  it('does not come back when removing it failed the first time', async () => {
    const page = openPage();
    log(page, 'a1');
    await settle();
    const del = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => { throw new Error('storage'); });
    takeBackEverything(page);
    await settle();
    del.mockRestore();
    window.dispatchEvent(new Event('pagehide'));
    expect(held(await reopen())).toEqual([]);
  });
});

describe('another login taking over', () => {
  const takeOver = async (client, login) => { // as AuthContext does it
    setOutboxScope(login);
    clearOutboxMutations(client);
    await restoreOutbox(client);
  };

  it('keeps each one’s writes under their own login, there and back', async () => {
    const client = openPage(ALEX);
    log(client, 'alex-1');
    log(client, 'alex-2');
    await takeOver(client, SAM);
    expect(held(client)).toEqual([]);
    log(client, 'sam-1');
    await takeOver(client, ALEX);
    expect(held(client)).toEqual(['alex-1', 'alex-2']);
    await settle();
    expect([await onDisk(ALEX), await onDisk(SAM)]).toEqual([['alex-1', 'alex-2'], ['sam-1']]);
  });

  it('removes a write that lands after its login has gone, so it is not sent again', async () => {
    onlineManager.setOnline(true);
    let land;
    logLiveSet.mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
    const client = openPage(ALEX);
    log(client, 'alex-1');
    await vi.waitFor(() => expect(land).toBeDefined());
    await takeOver(client, SAM);
    expect(await onDisk(ALEX)).toEqual(['alex-1']);
    land(landed);
    await settle();
    expect(await onDisk(ALEX)).toEqual([]);
    await takeOver(client, ALEX);
    await settle();
    expect(sent()).toEqual(['alex-1']);
  });

  it('puts back nobody else’s writes when the login changed while they were being read', async () => {
    log(openPage(ALEX), 'alex-1');
    await settle();
    close();
    log(openPage(SAM), 'sam-1');
    await settle();
    close();
    const client = openPage(ALEX);
    const opening = restoreOutbox(client);
    setOutboxScope(SAM);
    await opening;
    expect(held(client)).toEqual(['sam-1']);
  });

  it('leaves a write under the login that made it when another tab signs in as somebody else', async () => {
    const client = openPage(ALEX);
    log(client, 'alex-1');
    await settle();
    setOutboxScope(SAM); // the other tab: this page still holds Alex's write
    patchPendingLogSetDisplay(client, 'alex-1', { weight: 105 });
    await settle();
    expect(await onDisk(SAM)).toEqual([]);
    expect((await savedWrites(ALEX))[0].state.variables.weight).toBe(105);
  });

  it('keeps the writes of a login that has only just learned its id', async () => {
    const client = openPage({ accountId: '1', userId: null });
    log(client, 'a1');
    await settle();
    setOutboxScope(ALEX);
    await keepUnderThisLogin(client);
    expect(await onDisk(ALEX)).toEqual(['a1']);
    expect(await onDisk({ accountId: '1' })).toEqual([]);
    expect(held(await reopen(ALEX))).toEqual(['a1']);
  });
});

describe('storage that fails', () => {
  it('keeps the others when one cannot be saved, and saves it at the next chance', async () => {
    const page = openPage();
    const puts = failPuts((_, value) => value.state?.variables.tempId === 'a2');
    ['a1', 'a2', 'a3'].forEach((name) => log(page, name));
    await settle();
    expect(await onDisk()).toEqual(['a1', 'a3']);
    puts.mockRestore();
    window.dispatchEvent(new Event('pagehide'));
    await settle();
    expect(await onDisk()).toEqual(['a1', 'a2', 'a3']);
  });

  it('goes on saving after storage that refused everything', async () => {
    const page = openPage();
    const off = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => { throw new Error('off'); });
    log(page, 'a1');
    await settle();
    off.mockRestore();
    log(page, 'a2');
    await settle();
    expect(await onDisk()).toEqual(['a1', 'a2']);
  });

  it('saves a write whose error cannot be stored, without the error', async () => {
    onlineManager.setOnline(true);
    logLiveSet.mockRejectedValue({ status: 400, retry: () => {} });
    const page = openPage();
    log(page, 'a1');
    await vi.waitFor(() => expect(find(page, 'a1')[0].state.status).toBe('error'));
    await settle();
    expect((await savedWrites(ALEX))[0].state).toMatchObject({ status: 'error', variables: { tempId: 'a1' } });
  });

  it('never puts an older number over a newer one, when the older save fails last', async () => {
    const page = openPage();
    const { put } = IDBObjectStore.prototype;
    const puts = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function maybe(value, key) {
      // Its transaction ends a while later, without it.
      if (value.state?.variables.weight === 100) return put.call(this, () => {}, key);
      return put.call(this, value, key);
    });
    log(page, 'a1');
    await Promise.resolve();
    patchPendingLogSetDisplay(page, 'a1', { weight: 105 });
    window.dispatchEvent(new Event('pagehide'));
    await settle();
    puts.mockRestore();
    log(page, 'a2'); // whatever failed is tried again
    await settle();
    expect((await savedWrites(ALEX)).map((m) => m.state.variables.weight)).toEqual([105, 100]);
  });

  it('never brings back what was accepted while an older save of it was failing', async () => {
    const page = openPage();
    const puts = failPuts((key) => key.startsWith('worktrac-write:'));
    log(page, 'a1');
    await settle();
    puts.mockRestore();
    onlineManager.setOnline(true);
    await page.resumePausedMutations();
    await settle();
    expect(await onDisk()).toEqual([]);
    expect(held(await reopen())).toEqual([]);
  });
});

describe('a queue left by a build up to 2.5', () => {
  it('becomes one record for each write, in the same order, and the list is gone', async () => {
    await leftByOlderBuild(['a1', 'a2', 'a3']);
    const client = openPage();
    await restoreOutbox(client);
    expect(held(client)).toEqual(['a1', 'a2', 'a3']);
    expect(await onDisk()).toEqual(['a1', 'a2', 'a3']);
    expect(await get(OLDER)).toBeUndefined();
  });

  it('is sent once when Huddle was closed before the list was removed', async () => {
    await leftByOlderBuild(['a1', 'a2']);
    const list = await get(OLDER);
    await restoreOutbox(openPage());
    await set(OLDER, list);
    const client = await reopen();
    expect(held(client)).toEqual(['a1', 'a2']);
    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    expect(sent()).toEqual(['a1', 'a2']);
  });

  it('is not removed while its writes could not be saved one by one', async () => {
    await leftByOlderBuild(['a1', 'a2']);
    const puts = failPuts((key) => key.startsWith('worktrac-write:'));
    const client = openPage();
    await restoreOutbox(client);
    expect(held(client)).toEqual(['a1', 'a2']);
    puts.mockRestore();
    expect(await get(OLDER)).toBeDefined();
    expect(held(await reopen())).toEqual(['a1', 'a2']);
  });

  it('keeps every write in it, also when one is damaged or two were given the same number', async () => {
    await leftByOlderBuild(['a1']);
    const { mutations: [first] } = await get(OLDER);
    localStorage.clear();
    await leftByOlderBuild(['a2']);
    const { mutations: [second] } = await get(OLDER);
    expect(second.state.variables.enqueueSeq).toBe(first.state.variables.enqueueSeq);
    await set(OLDER, { mutations: [first, null, second] });
    const client = openPage();
    await restoreOutbox(client);
    expect(held(client).sort()).toEqual(['a1', 'a2']);
  });

  it('joins the one from before logins were told apart, and goes to one login only', async () => {
    await leftByOlderBuild(['before'], 'worktrac-outbox:1');
    await leftByOlderBuild(['since']);
    expect(held(await reopen(ALEX)).sort()).toEqual(['before', 'since']);
    await leftByOlderBuild(['late'], 'worktrac-outbox:1');
    const sam = openPage(SAM);
    await restoreOutbox(sam);
    expect(held(sam)).toEqual([]);
  });
});

// Every place Huddle can be closed at: after 0, 1, 2 ... transactions, with nothing after it reaching the disk.
it('has every set, once, wherever Huddle is closed while it saves, opens and moves an older queue', async () => {
  const { transaction } = IDBDatabase.prototype;
  const ends = [];
  for (let closedAfter = 0; closedAfter < 9; closedAfter += 1) {
    await clear();
    await leftByOlderBuild(['a1', 'a2', 'a3']);
    const page = openPage();
    let begun = 0;
    const dying = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function maybe(...args) {
      if (args[1] === 'readwrite') begun += 1;
      if (begun > closedAfter) throw new Error('closed');
      return transaction.apply(this, args);
    });
    restoreOutbox(page).then(() => log(page, 'a4'));
    await settle(400);
    dying.mockRestore();
    const saved = [...new Set((await entries()).flatMap(([, value]) => names(value.mutations ?? [value])))].sort();
    const client = await reopen();
    expect(held(client).sort()).toEqual(saved);
    expect(saved.slice(0, 3)).toEqual(['a1', 'a2', 'a3']);
    ends.push(saved.length);
    close();
  }
  expect([Math.min(...ends), Math.max(...ends)]).toEqual([3, 4]); // it was closed before the last one, and after
});
