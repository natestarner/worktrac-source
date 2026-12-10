import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./client', () => ({ apiClient: { post: vi.fn(), put: vi.fn() } }));

import { apiClient } from './client';
import { createRoutine, updateRoutine } from './routines';

// The routine request carries everything the builder sends: a field this layer leaves out never
// reaches the server, whatever the draft holds (the rounds were dropped here at first, and only the
// e2e read-back noticed).
describe('routine writes', () => {
  const request = {
    name: 'Circuit',
    family: false,
    routineType: 'timed',
    rounds: 3,
    roundRestSeconds: 60,
    roundRestUntilReady: true,
    exercises: [{ exerciseId: 1, section: 'warmup' }],
  };

  beforeEach(() => vi.clearAllMocks());

  it('sends the rounds, the round rest and each step’s section on create and on update', () => {
    createRoutine(7, request);
    updateRoutine(7, 9, request);
    expect(apiClient.post).toHaveBeenCalledWith('/api/people/7/routines', request);
    expect(apiClient.put).toHaveBeenCalledWith('/api/people/7/routines/9', request);
  });
});
