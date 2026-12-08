import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { logLiveSet } from '../api/sets';
import { startWorkout } from '../api/sessions';
import { dispatchDurableWrite, LOG_SET_MUTATION_KEY, registerOfflineMutationDefaults, START_WORKOUT_MUTATION_KEY } from './queryClient';

// A timed routine's review can be saved after its workout is over, even days later. The server then
// places its sets in the run's own workout (WorkoutSessionService#sessionForRoutineSet), an ENDED
// one, and its answer must never become this person's live workout -- that would put a routine done
// days ago into today's workout on the device (phase 5, #7).

vi.mock('../api/sets', async (importOriginal) => ({ ...(await importOriginal()), logLiveSet: vi.fn() }));
vi.mock('../api/sessions', async (importOriginal) => ({
  ...(await importOriginal()),
  startWorkout: vi.fn(),
  getHistory: vi.fn(() => new Promise(() => {})),
}));

const TODAY = { id: 60, startedAt: '2026-12-09T09:00:00.000Z', endedAt: null, manual: false };
const EARLIER = { id: 50, startedAt: '2026-12-07T18:00:00.000Z', endedAt: '2026-12-07T18:20:00.000Z', manual: false };

const VARS = {
  mode: 'live', personId: 7, sessionId: null, exerciseId: 22, exerciseName: 'Goblet Squat', unit: 'lb',
  weight: 50, reps: 12, durationSeconds: null, elapsedSeconds: 45,
  tempId: 'optimistic-review-k7-1', idempotencyKey: 'review-k7-1', clientLoggedAt: '2026-12-07T18:02:00.000Z',
  routineRun: { key: 'k7', routineId: 5, routineName: 'Intervals', startedAt: EARLIER.startedAt, groupKey: null, stepId: 2 },
};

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

describe('saving a review into a workout that is over', () => {
  it("a set placed in an ended workout leaves today's live workout alone", async () => {
    logLiveSet.mockResolvedValue({ set: { id: 900, weight: 50, reps: 12, unit: 'lb' }, session: EARLIER, isPR: false });
    client.setQueryData(queryKeys.liveSession(7), TODAY);

    await dispatchDurableWrite(client, LOG_SET_MUTATION_KEY, VARS);

    expect(logLiveSet).toHaveBeenCalledWith(7, expect.objectContaining({ elapsedSeconds: 45, clientLoggedAt: VARS.clientLoggedAt }));
    expect(client.getQueryData(queryKeys.liveSession(7))).toEqual(TODAY);
  });

  it('with no workout open it does not open one either', async () => {
    logLiveSet.mockResolvedValue({ set: { id: 901, weight: 50, reps: 12, unit: 'lb' }, session: EARLIER, isPR: false });
    client.setQueryData(queryKeys.liveSession(7), null);

    await dispatchDurableWrite(client, LOG_SET_MUTATION_KEY, VARS);

    expect(client.getQueryData(queryKeys.liveSession(7))).toBeNull();
  });

  it('a set placed in an OPEN workout still becomes the live one, as before', async () => {
    logLiveSet.mockResolvedValue({ set: { id: 902, weight: 50, reps: 12, unit: 'lb' }, session: TODAY, isPR: false });
    client.setQueryData(queryKeys.liveSession(7), { id: null, startedAt: TODAY.startedAt });

    await dispatchDurableWrite(client, LOG_SET_MUTATION_KEY, VARS);

    expect(client.getQueryData(queryKeys.liveSession(7))).toEqual(TODAY);
  });

  it('a start answered with an ended workout is never written as live', async () => {
    startWorkout.mockResolvedValue(EARLIER);
    client.setQueryData(queryKeys.liveSession(7), null);

    await dispatchDurableWrite(client, START_WORKOUT_MUTATION_KEY, {
      personId: 7, tempId: 'start-k7', startedAt: EARLIER.startedAt, routineRun: VARS.routineRun,
    });

    expect(client.getQueryData(queryKeys.liveSession(7))).toBeNull();
  });
});
