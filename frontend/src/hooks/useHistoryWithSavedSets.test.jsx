import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useHistoryWithSavedSets } from './useHistoryWithSavedSets';
import { DELETE_SET_MUTATION_KEY, EDIT_SET_MUTATION_KEY, registerOfflineMutationDefaults } from '../lib/queryClient';
import { markSetConfirmed } from '../lib/confirmedSets';
import { queryKeys } from '../api/queryKeys';

vi.mock('../api/sessions', () => ({ getHistory: vi.fn(() => new Promise(() => {})) }));

const PERSON = 7;
const BENCH = 1;
const FETCHED = 1_000_000;
const set = (reps, extra = {}) => ({ weight: 0, reps, durationSeconds: null, unit: 'lb', ...extra });
const past = { id: 20, startedAt: '2026-08-10T17:00:00Z', entries: [{ exerciseId: BENCH, exerciseName: 'Bench', sets: [set(10)], note: null }] };
const newer = { id: 30, startedAt: '2026-08-12T17:00:00Z' };

function newClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  const value = { format: 2, months: { '2026-08': { fp: 'a', sessions: [past] } }, checked: {} };
  client.setQueryData(queryKeys.history(PERSON), value, { updatedAt: FETCHED });
  return client;
}

const add = (client, mutationKey, state) => client.getMutationCache().build(client, { mutationKey }, state);

// A set the server saved at `at`, relative to the History above being fetched.
function saved(client, tempId, id, reps, { at = 1, exerciseId = BENCH, session = newer } = {}) {
  markSetConfirmed(tempId, FETCHED + at);
  add(client, ['logSet', PERSON, exerciseId], {
    status: 'success',
    variables: { tempId, personId: PERSON, exerciseId },
    data: { set: set(reps, { id }), session },
  });
}

function repsShown(client, exceptSessionId = null) {
  const { result } = renderHook(() => useHistoryWithSavedSets(PERSON, BENCH, exceptSessionId), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return result.current.historyWithSaved.map((s) => [s.id, s.entries[0].sets.map((x) => x.reps)]);
}

describe('useHistoryWithSavedSets', () => {
  it('adds a workout saved since History was fetched', () => {
    const client = newClient();
    saved(client, 'a', 1, 12);
    saved(client, 'b', 2, 11);
    expect(repsShown(client)).toEqual([[30, [12, 11]], [20, [10]]]);
  });

  it('adds nothing History was fetched after, nothing of the workout on screen, and no other exercise', () => {
    const client = newClient();
    saved(client, 'c', 1, 12, { at: -1 });
    expect(repsShown(client)).toEqual([[20, [10]]]);
    saved(client, 'd', 2, 12);
    expect(repsShown(client, newer.id)).toEqual([[20, [10]]]);

    const other = newClient();
    saved(other, 'e', 1, 12, { exerciseId: 99 });
    expect(repsShown(other)).toEqual([[20, [10]]]);
  });

  // A save whose answer was lost: History, fetched meanwhile, already holds it when a retry confirms it.
  it('counts a set once when History got it before this phone heard it was saved', () => {
    const client = newClient();
    saved(client, 'i', 1, 10, { at: 5, session: past });
    expect(repsShown(client)).toEqual([[20, [10]]]);
    // A second one that reads the same is a second set.
    saved(client, 'j', 2, 10, { at: 6, session: past });
    expect(repsShown(client)).toEqual([[20, [10, 10]]]);
  });

  // A weak signal through a long workout: sets save, History never refreshes. TanStack drops a saved
  // write after five minutes unless told otherwise.
  it('still has a set saved early in a long workout, hours later', () => {
    vi.useFakeTimers();
    try {
      const client = newClient();
      registerOfflineMutationDefaults(client);
      const at = Date.now() + 1;
      markSetConfirmed('k', at);
      client.getMutationCache().build(
        client,
        client.defaultMutationOptions({ mutationKey: ['logSet', PERSON, BENCH] }),
        {
          status: 'success',
          variables: { tempId: 'k', personId: PERSON, exerciseId: BENCH },
          data: { set: set(12, { id: 1 }), session: newer },
        },
      );
      vi.advanceTimersByTime(3 * 60 * 60 * 1000);
      markSetConfirmed('l');
      expect(repsShown(client)).toEqual([[30, [12]], [20, [10]]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows an edit and drops a delete of those sets, by either id, unless the server refused it', () => {
    const client = newClient();
    saved(client, 'f', 1, 12);
    saved(client, 'g', 2, 11);
    saved(client, 'h', 3, 10);
    const pending = { status: 'pending', isPaused: true };
    add(client, EDIT_SET_MUTATION_KEY, { ...pending, variables: { setId: 'f', weight: 0, reps: 8 } });
    add(client, EDIT_SET_MUTATION_KEY, { ...pending, variables: { setId: 1, weight: 0, reps: 9 } });
    add(client, DELETE_SET_MUTATION_KEY, { ...pending, variables: { setId: 2 } });
    add(client, DELETE_SET_MUTATION_KEY, { status: 'error', error: { status: 400 }, variables: { setId: 'h' } });
    expect(repsShown(client)).toEqual([[30, [9, 10]], [20, [10]]]);
  });

  it('keeps a warm-up mark through a later edit that says nothing of it, and drops it when it is taken off', () => {
    const client = newClient();
    const pending = { status: 'pending' };
    const shown = () => {
      const { result } = renderHook(() => useHistoryWithSavedSets(PERSON, BENCH, null), {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
      });
      return result.current.historyWithSaved[0].entries[0].sets.map((s) => [s.reps, s.warmup ?? false]);
    };
    saved(client, 'a', 1, 12);
    add(client, EDIT_SET_MUTATION_KEY, { ...pending, variables: { setId: 1, weight: 0, reps: 12, warmup: true } });
    add(client, EDIT_SET_MUTATION_KEY, { ...pending, variables: { setId: 1, weight: 0, reps: 9 } });
    expect(shown()).toEqual([[9, true]]);
    add(client, EDIT_SET_MUTATION_KEY, { ...pending, variables: { setId: 1, weight: 0, reps: 9, warmup: false } });
    expect(shown()).toEqual([[9, false]]);
  });
});
