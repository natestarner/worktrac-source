import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { liveWorkoutHasSets } from './endWorkout';

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('liveWorkoutHasSets', () => {
  it('is false for a live workout nothing is in, and for no workout at all', () => {
    const c = client();
    expect(liveWorkoutHasSets(7, c)).toBe(false);
    c.setQueryData(queryKeys.liveSession(7), { id: 55, startedAt: '2026-12-08T10:00:00Z' });
    c.setQueryData(queryKeys.history(7), [{ id: 55, entries: [] }]);
    expect(liveWorkoutHasSets(7, c)).toBe(false);
  });

  it('is true once History holds a set in it', () => {
    const c = client();
    c.setQueryData(queryKeys.liveSession(7), { id: 55 });
    c.setQueryData(queryKeys.history(7), [{ id: 55, entries: [{ exerciseId: 1, sets: [{ id: 1 }] }] }]);
    expect(liveWorkoutHasSets(7, c)).toBe(true);
  });

  it('is true while the Log screen holds a set History has not caught up to', () => {
    const c = client();
    c.setQueryData(queryKeys.liveSession(7), { id: 55 });
    c.setQueryData(queryKeys.sessionSets(55, 1), [{ id: 9 }]);
    expect(liveWorkoutHasSets(7, c)).toBe(true);
  });
});
