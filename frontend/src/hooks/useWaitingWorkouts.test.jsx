import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { markCreatesEnded } from '../lib/endedSessions';
import { OUTBOX_SCOPE_ID } from '../lib/outboxPersistence';
import { END_WORKOUT_MUTATION_KEY } from '../lib/queryClient';
import { useWaitingWorkouts } from './useWaitingWorkouts';

vi.mock('../api/sessions', () => ({ getHistory: vi.fn(() => new Promise(() => {})) }));
vi.mock('../api/exercises', () => ({ listExercises: vi.fn(() => new Promise(() => {})) }));

const PERSON = 7;
const scope = { id: OUTBOX_SCOPE_ID };
let client;
let seq;

function queue(mutationKey, variables, state = { isPaused: true }) {
  seq += 1;
  const vars = { personId: PERSON, enqueueSeq: seq, ...variables };
  client.getMutationCache().build(client, { mutationKey, scope }, { status: 'pending', failureCount: 0, variables: vars, ...state });
}
const log = (tempId, exerciseId, at, state) =>
  queue(['logSet', PERSON, exerciseId], { tempId, exerciseId, weight: 100, reps: 8, unit: 'lb', clientLoggedAt: at }, state);
function end(tempIds, at) {
  markCreatesEnded(PERSON, tempIds);
  queue(END_WORKOUT_MUTATION_KEY, { endedAt: at });
}
function waiting(...args) {
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useWaitingWorkouts(PERSON, ...args), { wrapper });
  return result.current.map((w) => [w.startedAt, w.entries.map((e) => [e.exerciseId, e.sets.length])]);
}

describe('useWaitingWorkouts', () => {
  beforeEach(() => {
    localStorage.clear();
    seq = 0;
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(queryKeys.history(PERSON), { format: 2, months: {}, checked: {} }, { updatedAt: 1 });
  });

  it('is each finished workout still here, newest first, and not the one in progress', () => {
    log('a', 1, '2026-12-31T07:00:00Z');
    log('b', 1, '2026-12-31T07:02:00Z');
    log('c', 2, '2026-12-31T07:04:00Z');
    end(['a', 'b', 'c'], '2026-12-31T07:10:00Z');
    log('d', 3, '2026-12-31T09:00:00Z');
    end(['d'], '2026-12-31T09:10:00Z');
    log('e', 1, '2026-12-31T11:00:00Z');
    expect(waiting()).toEqual([
      ['2026-12-31T09:00:00Z', [[3, 1]]],
      ['2026-12-31T07:00:00Z', [[1, 2], [2, 1]]],
    ]);
    expect(waiting(1)).toEqual([['2026-12-31T07:00:00Z', [[1, 2]]]]);
  });

  // 2.7's end user test, SAV-F11: on a slow connection History said nothing was logged, right after the first workout.
  it('is a finished one too while its save is simply on its way', () => {
    log('a', 1, '2026-12-31T07:00:00Z', { isPaused: false });
    end(['a'], '2026-12-31T07:10:00Z');
    expect(waiting()).toEqual([['2026-12-31T07:00:00Z', [[1, 1]]]]);
  });
});
