// A workout keeps the zone its device was in at the tap (V205). A queued write can be sent hours later, from
// another city, so the zone travels in the write and is never read again when it is sent.
import { MutationObserver, QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  LOG_SET_MUTATION_KEY, SAVE_NOTE_MUTATION_KEY, START_WORKOUT_MUTATION_KEY, registerOfflineMutationDefaults,
} from './queryClient';
import { logLiveSet, logSetIntoSession } from '../api/sets';
import { saveLiveExerciseNote } from '../api/notes';
import { startWorkout } from '../api/sessions';

vi.mock('../api/sets', () => ({ logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), editSet: vi.fn(), deleteSet: vi.fn() }));
vi.mock('../api/notes', () => ({ saveLiveExerciseNote: vi.fn(), saveSessionExerciseNote: vi.fn() }));
vi.mock('../api/sessions', () => ({ startWorkout: vi.fn(), endWorkout: vi.fn(), getLiveSession: vi.fn(), getHistory: vi.fn() }));

let client;
const queue = (mutationKey, variables) =>
  new MutationObserver(client, { ...client.getMutationDefaults(mutationKey), mutationKey }).mutate(variables).catch(() => {});
const SET = { personId: 7, exerciseId: 1, weight: 100, reps: 5, clientLoggedAt: '2026-12-27T12:00:00.000Z' };
const RUN = { key: 'r', routineId: 3, routineName: 'Legs', startedAt: SET.clientLoggedAt, groupKey: null };
// As the server gets it: a key with no value isn't in the JSON at all.
const sent = (body) => JSON.parse(JSON.stringify(body));

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  registerOfflineMutationDefaults(client, { retry: false });
  logLiveSet.mockResolvedValue({ session: { id: 101, endedAt: null }, set: { id: 201 } });
  logSetIntoSession.mockResolvedValue({ session: { id: 55 }, set: { id: 202 } });
  saveLiveExerciseNote.mockResolvedValue({ sessionId: 101, exerciseId: 1, note: 'x' });
  startWorkout.mockResolvedValue({ id: 101, startedAt: SET.clientLoggedAt, endedAt: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

it('a set, a start and a note queued in one zone still say so when they are sent from another', async () => {
  onlineManager.setOnline(false);
  queue(LOG_SET_MUTATION_KEY, { ...SET, mode: 'live', idempotencyKey: 'a', timeZone: 'America/New_York' });
  queue(START_WORKOUT_MUTATION_KEY, { personId: 7, tempId: 'start-r', startedAt: SET.clientLoggedAt, routineRun: RUN, timeZone: 'America/New_York' });
  queue(SAVE_NOTE_MUTATION_KEY, { mode: 'live', personId: 7, sessionId: null, exerciseId: 1, note: 'x', timeZone: 'America/New_York' });
  await vi.waitFor(() => expect(client.getMutationCache().getAll().filter((m) => m.state.isPaused)).toHaveLength(3));

  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Tokyo' });
  onlineManager.setOnline(true);
  await client.resumePausedMutations();
  await vi.waitFor(() => expect(saveLiveExerciseNote).toHaveBeenCalled());
  for (const call of [logLiveSet, startWorkout, saveLiveExerciseNote]) {
    expect(call.mock.calls[0][1].timeZone).toBe('America/New_York');
  }
});

it('one an older build queued goes through as it was, with no zone made up for it', async () => {
  await queue(LOG_SET_MUTATION_KEY, { ...SET, mode: 'live', idempotencyKey: 'a' });
  await queue(START_WORKOUT_MUTATION_KEY, { personId: 7, tempId: 'start-r', startedAt: SET.clientLoggedAt, routineRun: RUN });
  await queue(SAVE_NOTE_MUTATION_KEY, { mode: 'live', personId: 7, sessionId: null, exerciseId: 1, note: 'x' });
  for (const call of [logLiveSet, startWorkout, saveLiveExerciseNote]) {
    expect(call).toHaveBeenCalledTimes(1);
    expect(sent(call.mock.calls[0][1])).not.toHaveProperty('timeZone');
  }
});

it('a set added to a workout from the past says nothing: that workout has its own', async () => {
  await queue(LOG_SET_MUTATION_KEY, { ...SET, mode: 'session', sessionId: 55, idempotencyKey: 'a', timeZone: 'Asia/Tokyo' });
  expect(sent(logSetIntoSession.mock.calls[0][1])).not.toHaveProperty('timeZone');
});
