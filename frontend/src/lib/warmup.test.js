import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { editSet } from '../api/sets';
import { registerOfflineMutationDefaults } from './queryClient';
import { hasUsedWarmups, noteWarmupUsed } from './warmupHint';
import { markWarmup } from './warmupMark';

vi.mock('../api/sets', () => ({ logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), editSet: vi.fn(), deleteSet: vi.fn() }));

describe('markWarmup', () => {
  it('shows at once and sends the set’s own numbers with the mark', async () => {
    editSet.mockResolvedValue({});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
    const set = { id: 3, weight: 95, reps: 10, unit: 'lb' };
    const key = queryKeys.sessionSets(55, 1);
    client.setQueryData(key, [set, { id: 4, weight: 185, reps: 5, unit: 'lb' }]);

    markWarmup(client, set, true, { personId: 7, sessionId: 55, exerciseId: 1, exerciseName: 'Bench' });
    expect(client.getQueryData(key).map((s) => s.warmup)).toEqual([true, undefined]);
    await vi.waitFor(() => expect(editSet).toHaveBeenCalledWith(3, expect.objectContaining({ weight: 95, reps: 10, warmup: true })));
  });

  it('finds the row by the id it was tapped under when the save landed first', () => {
    const client = new QueryClient();
    registerOfflineMutationDefaults(client, { retry: false });
    editSet.mockResolvedValue({});
    const key = queryKeys.sessionSets(55, 1);
    client.setQueryData(key, [{ id: 4, weight: 45, reps: 10 }, { id: 9, tempId: 'optimistic-a', weight: 95, reps: 10 }]);

    markWarmup(client, { id: 'optimistic-a', weight: 95, reps: 10, optimistic: true }, true, { personId: 7, sessionId: 55, exerciseId: 1, exerciseName: 'Bench' });
    expect(client.getQueryData(key).map((s) => s.warmup)).toEqual([undefined, true]);
  });
});

describe('the warm-up hint', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('is remembered for each account on this device', () => {
    expect(hasUsedWarmups(1)).toBe(false);
    noteWarmupUsed(1);
    expect(hasUsedWarmups(1)).toBe(true);
    expect(hasUsedWarmups(2)).toBe(false);
  });

  it('shows again rather than failing where nothing can be stored', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => noteWarmupUsed(1)).not.toThrow();
    expect(hasUsedWarmups(1)).toBe(false);
  });
});
