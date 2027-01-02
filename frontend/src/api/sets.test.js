import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './client';
import { logLiveSet, logSetIntoSession } from './sets';

vi.mock('./client', () => ({ apiClient: { post: vi.fn(() => Promise.resolve({})) } }));

const SET = { exerciseId: 3, weight: 135, reps: 5, durationSeconds: null, idempotencyKey: 'k1', clientLoggedAt: '2026-12-04T10:00:00Z' };
const RUN = { key: 'run-1', routineId: 9, routineName: 'Push Day', startedAt: '2026-12-04T09:58:00Z', stepId: 31 };

// The request bodies themselves. queryClient.test.js mocks these functions, so it proves the run
// reaches them, not that it leaves the device -- logLiveSet once dropped it here, and only the e2e
// run noticed (no run was ever opened).
describe('set requests', () => {
  beforeEach(() => apiClient.post.mockClear());

  it('a live set carries the routine run it was logged in', async () => {
    await logLiveSet(7, { ...SET, routineRun: RUN });
    expect(apiClient.post).toHaveBeenCalledWith('/api/people/7/live-sets', { ...SET, routineRun: RUN });
  });

  // Saved in the household's unit of the moment before: 95 lb queued before a change to kilos became 95 kg.
  it('either kind says what its weight is in', async () => {
    await logLiveSet(7, { ...SET, unit: 'lb' });
    await logSetIntoSession(12, { ...SET, unit: 'kg' });
    expect(apiClient.post.mock.calls.map(([, body]) => body.unit)).toEqual(['lb', 'kg']);
  });

  it('a live set outside a routine sends no run', async () => {
    await logLiveSet(7, { ...SET, routineRun: null });
    expect(apiClient.post.mock.calls[0][1]).not.toHaveProperty('routineRun');
  });

  it('a set added to a past workout sends no run', async () => {
    await logSetIntoSession(12, { ...SET, routineRun: RUN });
    expect(apiClient.post).toHaveBeenCalledWith('/api/sessions/12/sets', SET);
  });
});
