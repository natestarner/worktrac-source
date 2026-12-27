// The Watch's sets and this phone's own queue, with the real queue on a real (in-memory) IndexedDB.
import 'fake-indexeddb/auto';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { get } from 'idb-keyval';
import { afterEach, expect, it, vi } from 'vitest';
import WatchSync from './WatchSync';
import { setAuthToken } from '../../api/client';
import { __resetOutboxScopeForTests, attachOutboxPersistence, restoreOutbox, setOutboxScope } from '../../lib/outboxPersistence';
import { LOG_SET_MUTATION_KEY, dispatchDurableWrite, registerOfflineMutationDefaults } from '../../lib/queryClient';

const native = vi.hoisted(() => ({ onChange: null }));
vi.mock('../../lib/native', async (real) => ({
  ...(await real()),
  listenForWatch: (fn) => { native.onChange = fn; return () => {}; },
  forgetWatchSets: vi.fn(),
}));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { id: 1 }, user: { id: 2 }, people: [] }) }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ applyWatchRoutineSets: vi.fn(), setRestTimer: vi.fn() }) }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => ({ run: null }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ startRestTimer: vi.fn(), clearRestTimer: vi.fn() }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => true }) }));

const LOGIN = { accountId: 1, userId: 2 };
const weightsOf = (mutations) => (mutations ?? []).map((m) => m.state.variables.weight);
const onDisk = async () => weightsOf((await get('worktrac-outbox:1:2'))?.mutations);
const stop = [];

// A page as App.jsx starts one: its queue is written to disk on every change.
function startPage() {
  __resetOutboxScopeForTests();
  setOutboxScope(LOGIN);
  const client = new QueryClient();
  registerOfflineMutationDefaults(client);
  const detach = attachOutboxPersistence(client);
  stop.push(detach);
  return { client, close: detach };
}

afterEach(() => {
  stop.splice(0).forEach((detach) => detach());
  __resetOutboxScopeForTests();
  onlineManager.setOnline(true);
  setAuthToken(null);
});

it('keeps the sets waiting on this phone when the Watch has one too and Huddle is opened again', async () => {
  onlineManager.setOnline(false);
  setAuthToken('test-token');
  const before = startPage();
  for (const weight of [101, 102, 103]) {
    dispatchDurableWrite(before.client, LOG_SET_MUTATION_KEY, {
      mode: 'live', personId: 7, exerciseId: 1, weight, reps: 5, tempId: `optimistic-${weight}`, idempotencyKey: `${weight}`,
    });
  }
  await vi.waitFor(async () => expect(await onDisk()).toEqual([101, 102, 103]));
  before.close();

  // Opened again: native answers before the page has read its queue back.
  const { client } = startPage();
  render(<QueryClientProvider client={client}><WatchSync /></QueryClientProvider>);
  const set = { key: 'w', personId: 7, exerciseId: 1, exerciseName: 'Squat', unit: 'lb', weight: 201, reps: 5, loggedAt: Date.now() };
  await act(async () => {
    native.onChange({ installed: false, login: '1:2', sets: [set] });
    await new Promise((resolve) => { setTimeout(resolve, 50); }); // time enough to be written to disk
  });
  await act(() => restoreOutbox(client));

  await vi.waitFor(async () => expect(await onDisk()).toEqual([101, 102, 103, 201]));
  expect(weightsOf(client.getMutationCache().getAll())).toEqual([101, 102, 103, 201]);
});
