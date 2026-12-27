import 'fake-indexeddb/auto';
import { get, clear } from 'idb-keyval';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { outboxRestored, attachOutboxPersistence, awaitOutboxRestore, restoreOutbox, setOutboxScope, __resetOutboxScopeForTests } from './outboxPersistence';
import { LOG_SET_MUTATION_KEY, dispatchDurableWrite, registerOfflineMutationDefaults } from './queryClient';
import { setAuthToken } from '../api/client';

const SCOPE = { accountId: '1', userId: '2' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const weights = (list) => list.map((m) => m.state.variables.weight);
const stored = async () => weights((await get('worktrac-outbox:1:2'))?.mutations ?? []);
const queued = (client) => weights(client.getMutationCache().getAll());

function openPage() {
  const client = new QueryClient();
  registerOfflineMutationDefaults(client);
  return { client, detach: attachOutboxPersistence(client) };
}
const log = (client, weight) =>
  dispatchDurableWrite(client, LOG_SET_MUTATION_KEY, { mode: 'live', personId: 1, exerciseId: 5, weight, reps: 5, tempId: `optimistic-${weight}`, idempotencyKey: `${weight}` });

describe('a write made before the queue has been read back', () => {
  let page;
  beforeEach(async () => {
    __resetOutboxScopeForTests();
    setOutboxScope(SCOPE);
    setAuthToken('token');
    onlineManager.setOnline(false);
    const earlier = openPage();
    for (const weight of [101, 102, 103]) log(earlier.client, weight);
    await settle();
    earlier.detach();
    awaitOutboxRestore();
    page = openPage();
  });
  afterEach(async () => {
    page.detach();
    onlineManager.setOnline(true);
    setAuthToken(null);
    __resetOutboxScopeForTests();
    await clear();
  });

  it('never replaces the sets already waiting, and is queued once itself', async () => {
    log(page.client, 201);
    await settle();
    expect(await stored()).toEqual([101, 102, 103]);
    await restoreOutbox(page.client);
    await settle();
    expect(queued(page.client).sort()).toEqual([101, 102, 103, 201]);
    expect((await stored()).sort()).toEqual([101, 102, 103, 201]);
  });

  it('waits its turn when it asks to', async () => {
    const hand = vi.fn(() => log(page.client, 201));
    outboxRestored().then(hand);
    await settle();
    expect(hand).not.toHaveBeenCalled();
    await restoreOutbox(page.client);
    await settle();
    expect(await stored()).toEqual([101, 102, 103, 201]);
  });

  it('is saved when nothing was waiting', async () => {
    await clear();
    log(page.client, 201);
    await restoreOutbox(page.client);
    await settle();
    expect(await stored()).toEqual([201]);
  });
});
