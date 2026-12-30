// The screens kept on the device belong to the login that saved them.
import 'fake-indexeddb/auto';
import { QueryClient, QueryObserver, hydrate } from '@tanstack/react-query';
import { clear, get, set } from 'idb-keyval';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __resetOutboxScopeForTests, setOutboxScope } from './outboxPersistence';
import { queryClient, queryPersister, resetQueryCache, saveScreensNow } from './queryClient';

const KEY = 'worktrac-query-cache';
const ALEX = { accountId: 1, userId: 2 };
const SAM = { accountId: 1, userId: 3 };
const screens = (name) => ({ buster: '', timestamp: 1, clientState: { mutations: [], queries: [{ name }] } });
const opened = async () => (await queryPersister.restoreClient())?.clientState.queries.map((q) => q.name);

beforeEach(async () => {
  await clear();
  setOutboxScope(ALEX);
});
afterEach(() => __resetOutboxScopeForTests());

it('opens for the login that saved them, and for no other', async () => {
  queryPersister.persistClient(screens('alex'));
  await vi.waitFor(async () => expect(await get(KEY)).toBeDefined());
  expect(await opened()).toEqual(['alex']);
  setOutboxScope(SAM);
  expect(await opened()).toBeUndefined();
});

it('still belongs to the login it was saved for when it reaches the disk after another has signed in', async () => {
  queryPersister.persistClient(screens('first')); // the next one waits its second
  queryPersister.persistClient(screens('alex'));
  resetQueryCache();
  setOutboxScope(SAM);
  await vi.waitFor(async () => expect(JSON.parse(await get(KEY)).clientState.queries).toEqual([{ name: 'alex' }]), 3000);
  expect(await opened()).toBeUndefined();
});

it('says whose they are when the app is put away, too', async () => {
  queryClient.setQueryData(['x'], 1);
  await saveScreensNow();
  expect(await queryPersister.restoreClient()).toBeDefined();
  setOutboxScope(SAM);
  expect(await queryPersister.restoreClient()).toBeUndefined();
});

it('opens what a build up to 2.5 saved, which doesn’t say', async () => {
  await set(KEY, JSON.stringify(screens('older')));
  expect(await opened()).toEqual(['older']);
});

// Somebody with a routine was held on Explore (WebKit, 1 run in 40): Routines was already up when an empty list saved
// before the routine was made was read back, and its count of answers passed for one of this screen's own.
it('never passes for the server’s answer on a screen that was up before it was read back', async () => {
  const queryKey = ['routines', 7];
  await queryClient.fetchQuery({ queryKey, queryFn: async () => [] });
  await saveScreensNow();

  const reopened = new QueryClient();
  const screen = new QueryObserver(reopened, { queryKey, queryFn: async () => ['Legs'], staleTime: 60_000 });
  hydrate(reopened, (await queryPersister.restoreClient()).clientState);
  expect(screen.getCurrentQuery().state.data).toEqual([]);
  screen.setOptions(screen.options); // as the render after the restore does
  expect(screen.getCurrentResult()).toMatchObject({ data: [], isFetchedAfterMount: false });

  const stop = screen.subscribe(() => {});
  await screen.refetch();
  expect(screen.getCurrentResult()).toMatchObject({ data: ['Legs'], isFetchedAfterMount: true });
  stop();
});
