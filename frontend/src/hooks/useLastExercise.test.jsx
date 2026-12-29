import { MutationObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLastExercise } from './useLastExercise';
import { LOG_SET_MUTATION_KEY, DELETE_SET_MUTATION_KEY, registerOfflineMutationDefaults } from '../lib/queryClient';
import { queryKeys } from '../api/queryKeys';
import { logLiveSet, deleteSet } from '../api/sets';

vi.mock('../api/sets', () => ({ logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), editSet: vi.fn(), deleteSet: vi.fn() }));
vi.mock('../api/exercises', () => ({ addExercise: vi.fn(), favoriteExercise: vi.fn(), unfavoriteExercise: vi.fn() }));
vi.mock('../api/notes', () => ({ saveLiveExerciseNote: vi.fn(), saveSessionExerciseNote: vi.fn() }));
vi.mock('../api/sessions', () => ({ endWorkout: vi.fn(), getHistory: vi.fn(() => new Promise(() => {})) }));
const catalog = [{ id: 1, name: 'Bench Press', imageKey: 'bench' }, { id: 2, name: 'Row', imageKey: 'row' }];
vi.mock('./useExercises', () => ({ useExercises: () => ({ exercises: catalog }) }));

const PERSON = 7;
const SESSION = { id: 55, startedAt: '2026-09-03T18:00:00.000Z' };
const at = (minute) => `2026-09-03T18:${String(minute).padStart(2, '0')}:00.000Z`;
const entry = (exerciseId, sets) => ({
  exerciseId,
  exerciseName: catalog.find((e) => e.id === exerciseId).name,
  sets: Array.from({ length: sets }, () => ({ weight: 100, reps: 5, unit: 'lb' })),
});

let client;
const history = (entries) => client.setQueryData(queryKeys.history(PERSON), [{ ...SESSION, entries }]);
const rows = (exerciseId, minutes) =>
  client.setQueryData(queryKeys.sessionSets(SESSION.id, exerciseId), minutes.map((m) => ({ id: exerciseId * 100 + m, createdAt: at(m) })));

function write(key, variables) {
  return new MutationObserver(client, { ...client.getMutationDefaults(key), mutationKey: key }).mutate(variables).catch(() => {});
}
const log = (exerciseId, minute, more = {}) =>
  write(LOG_SET_MUTATION_KEY, {
    mode: 'live', personId: PERSON, exerciseId, exerciseName: catalog.find((e) => e.id === exerciseId).name,
    weight: 100, reps: 5, unit: 'lb', clientLoggedAt: at(minute), tempId: `optimistic-${exerciseId}-${minute}`, ...more,
  });
const last = (session = SESSION, person = PERSON) =>
  renderHook(() => useLastExercise(person, session), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  }).result;

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  registerOfflineMutationDefaults(client, { retry: false });
  // Never answers: a set still on its way, or no signal at all.
  logLiveSet.mockReturnValue(new Promise(() => {}));
  deleteSet.mockReturnValue(new Promise(() => {}));
});

describe('useLastExercise', () => {
  it('is null with nothing logged yet', () => {
    history([]);
    expect(last().current).toBeNull();
  });

  it('is the exercise on the server, with its picture', () => {
    history([entry(1, 3), entry(2, 2)]);
    expect(last().current).toEqual({ exerciseId: 2, exerciseName: 'Row', sets: 2, exercise: catalog[1] });
  });

  it('counts a set that has not synced, with no server workout at all', async () => {
    log(1, 5);
    log(1, 8);
    await waitFor(() => expect(last({ id: null, startedAt: at(5) }).current).toMatchObject({ exerciseName: 'Bench Press', sets: 2 }));
  });

  // Bench, Row, Bench: History lists Row last, because Bench was started first.
  it('follows someone alternating two exercises', async () => {
    history([entry(1, 1), entry(2, 1)]);
    log(1, 20);
    await waitFor(() => expect(last().current).toMatchObject({ exerciseName: 'Bench Press', sets: 2 }));
  });

  it('still does after a reload, from the sets this device has read', () => {
    history([entry(1, 2), entry(2, 1)]);
    rows(1, [5, 20]);
    rows(2, [10]);
    expect(last().current).toMatchObject({ exerciseName: 'Bench Press', sets: 2 });
  });

  it('follows another phone onto an exercise this one has no times for', () => {
    history([entry(1, 2), entry(2, 1)]);
    rows(1, [5, 20]);
    expect(last().current.exerciseName).toBe('Row');
  });

  it('takes a deleted set off at once, and moves back when it was the only one', async () => {
    history([entry(1, 2), entry(2, 1)]);
    rows(2, [10]);
    write(DELETE_SET_MUTATION_KEY, { setId: 210, personId: PERSON, exerciseId: 2, sessionId: SESSION.id });
    await waitFor(() => expect(last().current).toMatchObject({ exerciseName: 'Bench Press', sets: 2 }));
    write(DELETE_SET_MUTATION_KEY, { setId: 101, personId: PERSON, exerciseId: 1, sessionId: SESSION.id });
    await waitFor(() => expect(last().current.sets).toBe(1));
  });

  // The delete has landed and History has not been read since: the set must not come back for that moment.
  it('keeps it off after the delete lands, until History is read again', async () => {
    deleteSet.mockResolvedValue(undefined);
    client.setQueryData(queryKeys.history(PERSON), [{ ...SESSION, entries: [entry(1, 2)] }], { updatedAt: Date.now() - 1000 });
    await write(DELETE_SET_MUTATION_KEY, { setId: 101, personId: PERSON, exerciseId: 1, sessionId: SESSION.id });
    expect(client.getMutationCache().getAll()[0].state.status).toBe('success');
    expect(last().current.sets).toBe(1);
    client.setQueryData(queryKeys.history(PERSON), [{ ...SESSION, entries: [entry(1, 1)] }], { updatedAt: Date.now() + 1000 });
    expect(last().current.sets).toBe(1);
  });

  it('never shows another person’s sets, or a past workout’s', async () => {
    history([entry(1, 1)]);
    log(2, 20, { personId: 8 });
    log(2, 21, { mode: 'session', sessionId: 9 });
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(2));
    expect(last().current.exerciseName).toBe('Bench Press');
  });

  it('draws one the catalog does not have by its name', () => {
    client.setQueryData(queryKeys.history(PERSON), [{ ...SESSION, entries: [{ exerciseId: 99, exerciseName: 'Sled Drag', sets: [{}] }] }]);
    expect(last().current).toMatchObject({ exerciseName: 'Sled Drag', exercise: { id: 99, name: 'Sled Drag' } });
  });

  it('leaves warm-ups out of the count, and is still on an exercise that has only those', async () => {
    const warmup = { weight: 45, reps: 10, unit: 'lb', warmup: true };
    const benched = entry(1, 2);
    history([{ ...benched, sets: [warmup, ...benched.sets] }]);
    expect(last().current).toMatchObject({ exerciseName: 'Bench Press', sets: 2 });
    // Deleting the warm-up takes nothing off the count.
    write(DELETE_SET_MUTATION_KEY, { setId: 101, personId: PERSON, exerciseId: 1, sessionId: SESSION.id, warmup: true });
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(1));
    expect(last().current.sets).toBe(2);
    history([entry(1, 2), { ...entry(2, 0), sets: [warmup] }]);
    expect(last().current).toMatchObject({ exerciseName: 'Row', sets: 0 });
  });
});
