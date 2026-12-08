import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { startWorkout } from '../api/sessions';
import { isSessionEnded, markCreatesEnded } from './endedSessions';
import {
  dispatchDurableWrite,
  pendingLiveSetCreates,
  registerOfflineMutationDefaults,
  START_WORKOUT_MUTATION_KEY,
} from './queryClient';

// START_WORKOUT (phase 5): starting a timed routine starts the workout, as a queued durable write.

vi.mock('../api/sessions', async (importOriginal) => ({
  ...(await importOriginal()),
  startWorkout: vi.fn(),
  getHistory: vi.fn(() => new Promise(() => {})),
}));

const RUN = { key: 'run-1', routineId: 6, routineName: 'Intervals', startedAt: '2026-12-07T18:00:00.000Z', groupKey: null };
const VARS = { personId: 7, tempId: 'start-run-1', startedAt: RUN.startedAt, routineRun: RUN };

let client;

beforeEach(() => {
  localStorage.clear();
  client = new QueryClient();
  registerOfflineMutationDefaults(client, { retry: false });
});

afterEach(() => {
  vi.clearAllMocks();
  client.clear();
});

describe('START_WORKOUT', () => {
  it('sends the tap time and the run, and the answer becomes the live workout', async () => {
    startWorkout.mockResolvedValue({ id: 91, startedAt: RUN.startedAt });
    client.setQueryData(queryKeys.liveSession(7), { id: null, startedAt: RUN.startedAt });

    await dispatchDurableWrite(client, START_WORKOUT_MUTATION_KEY, VARS);

    expect(startWorkout).toHaveBeenCalledWith(7, { startedAt: RUN.startedAt, routineRun: RUN });
    expect(client.getQueryData(queryKeys.liveSession(7))).toEqual({ id: 91, startedAt: RUN.startedAt });
  });

  it('counts as a live create while queued, so the placeholder holds and an End can record it', async () => {
    let land;
    startWorkout.mockReturnValue(new Promise((resolve) => (land = resolve)));
    const sent = dispatchDurableWrite(client, START_WORKOUT_MUTATION_KEY, VARS);
    await vi.waitFor(() => expect(startWorkout).toHaveBeenCalled());

    expect(pendingLiveSetCreates(client, 7)).toEqual(['start-run-1']);
    expect(pendingLiveSetCreates(client, 8)).toEqual([]);

    land({ id: 92, startedAt: RUN.startedAt });
    await sent;
    expect(pendingLiveSetCreates(client, 7)).toEqual([]);
  });

  it('a workout ended before its start landed is marked ended, never written back as live', async () => {
    startWorkout.mockResolvedValue({ id: 93, startedAt: RUN.startedAt });
    // End workout was tapped while the start was still queued: no id to mark then.
    markCreatesEnded(7, ['start-run-1']);
    client.setQueryData(queryKeys.liveSession(7), null);

    await dispatchDurableWrite(client, START_WORKOUT_MUTATION_KEY, VARS);

    expect(isSessionEnded(7, 93)).toBe(true);
    expect(client.getQueryData(queryKeys.liveSession(7))).toBeNull();
  });
});
