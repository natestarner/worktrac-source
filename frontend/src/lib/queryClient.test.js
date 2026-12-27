import 'fake-indexeddb/auto';
import { MutationObserver, QueryClient, QueryObserver, dehydrate, hydrate, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CREATE_EXERCISE_MUTATION_KEY,
  DELETE_SET_MUTATION_KEY,
  EDIT_SET_MUTATION_KEY,
  LOG_SET_MUTATION_KEY,
  SAVE_NOTE_MUTATION_KEY,
  clearOutboxMutations,
  flushOutbox,
  persistOptions,
  MAX_SAFE_TIMEOUT_MS,
  queryClient,
  registerOfflineMutationDefaults,
  resetQueryCache,
  shouldDehydrateQuery,
  isDeadWrite,
  isUnsyncedWrite,
  hasUnsyncedWrites,
  shouldRetryWrite,
  refreshHistory,
  historyScopeFor,
  refreshHistoryForEveryone,
} from './queryClient';
import { clearExerciseIdMap, newTempExerciseId, setExerciseIdMapping } from './exerciseIdMap';
import { _getMappingForTest, clearSetIdMap, setSetIdMapping } from './setIdMap';
import { isSessionEnded, markCreatesEnded, markSessionEnded } from './endedSessions';
import { deleteSet, editSet, logLiveSet, logSetIntoSession } from '../api/sets';
import { getHistory } from '../api/sessions';
import { addExercise, favoriteExercise } from '../api/exercises';
import { saveLiveExerciseNote } from '../api/notes';
import { queryKeys } from '../api/queryKeys';
import { setAuthToken } from '../api/client';
import { HISTORY_FORMAT, fingerprintsOf, flattenHistory, heldForSync } from './historySync';

vi.mock('../api/sessions', async (importOriginal) => ({ ...(await importOriginal()), getHistory: vi.fn() }));
vi.mock('../api/sets', () => ({
  logLiveSet: vi.fn(),
  logSetIntoSession: vi.fn(),
  editSet: vi.fn(),
  deleteSet: vi.fn(),
  listSessionSets: vi.fn(),
}));

vi.mock('../api/notes', () => ({
  saveLiveExerciseNote: vi.fn(),
  saveSessionExerciseNote: vi.fn(),
}));

vi.mock('../api/exercises', () => ({
  addExercise: vi.fn(),
  favoriteExercise: vi.fn(),
  unfavoriteExercise: vi.fn(),
}));

describe('shouldRetryWrite (failure taxonomy, hardening #8)', () => {
  it('does NOT retry a real 4xx (the server\'s definitive answer)', () => {
    expect(shouldRetryWrite(0, { status: 400 })).toBe(false);
    expect(shouldRetryWrite(0, { status: 404 })).toBe(false);
    expect(shouldRetryWrite(0, { status: 409 })).toBe(false);
  });

  // 408 and 429 sit inside the 4xx range but explicitly mean "try again" -- an intermediary that
  // gave up waiting on a cold-starting backend, and a rate limit that by definition expires.
  // Treating them as definitive drops a durable write forever, which is the exact failure the
  // "a connectivity problem can never lose a write" invariant exists to prevent.
  it('DOES retry the two retryable 4xx codes (408 timeout, 429 rate limit)', () => {
    expect(shouldRetryWrite(0, { status: 408 })).toBe(true);
    expect(shouldRetryWrite(0, { status: 429 })).toBe(true);
    expect(shouldRetryWrite(50, { status: 429 })).toBe(true);
  });

  // Guards the boundary: widening the carve-out to all of 4xx would head-of-line-block the shared
  // serial outbox scope forever on a write that can never succeed.
  it('still treats the 4xx codes either side of them as definitive', () => {
    expect(shouldRetryWrite(0, { status: 407 })).toBe(false);
    expect(shouldRetryWrite(0, { status: 409 })).toBe(false);
    expect(shouldRetryWrite(0, { status: 428 })).toBe(false);
    expect(shouldRetryWrite(0, { status: 430 })).toBe(false);
  });

  it('retries a 5xx / gateway error / cold-start 503 (server unreachable)', () => {
    expect(shouldRetryWrite(0, { status: 500 })).toBe(true);
    expect(shouldRetryWrite(0, { status: 503 })).toBe(true);
    expect(shouldRetryWrite(0, { status: 504 })).toBe(true);
  });

  it('retries a fetch reject with no status (offline/connection failure)', () => {
    expect(shouldRetryWrite(0, new TypeError('Failed to fetch'))).toBe(true);
  });

  it('never gives up on a transient failure, no matter how many attempts have failed', () => {
    expect(shouldRetryWrite(7, { status: 503 })).toBe(true);
    expect(shouldRetryWrite(8, { status: 503 })).toBe(true);
    expect(shouldRetryWrite(100, { status: 503 })).toBe(true);
    expect(shouldRetryWrite(100, new TypeError('Failed to fetch'))).toBe(true);
  });
});

// The cache exists to be there when the server is not. A bound shorter than the session it serves
// throws it away from exactly the person most likely to need it: someone who has not opened the app
// in a while, whose backend has therefore scaled to zero. Measured 2026-09-02 at 25h with the
// backend cold -- the app booted with every section empty for the full 15s abort and beyond, which
// is the "logged in but none of my data is there" half of that day's report.
describe('persisted cache lifetime', () => {
  const gcTime = () => queryClient.getDefaultOptions().queries.gcTime;
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

  // THE invariant. persistQueryClient re-stamps `timestamp` on every persist, so maxAge measures
  // "how long since this device last opened the app" -- and the JWT lasts 30 days. Any shorter
  // bound leaves a window where a STILL-VALID session boots against a dead backend to an empty
  // exercise picker and cannot log anything. At the original 24h that window was 29 of the 30 days.
  it('never expires while the session that could use it is still valid', () => {
    expect(persistOptions.maxAge).toBeGreaterThanOrEqual(THIRTY_DAYS);
  });

  // gcTime answers a DIFFERENT question and must not be re-coupled to maxAge -- an earlier comment
  // in queryClient.js claimed it had to be >= maxAge, which is what dragged maxAge down under the
  // setTimeout ceiling and reintroduced the window above. Restore is hydrate() at boot and consults
  // no timer; gcTime only bounds how long an INACTIVE query lives in memory during a session.
  it('keeps an inactive query alive far longer than any real session', () => {
    expect(gcTime()).toBeGreaterThan(7 * 24 * 60 * 60 * 1000);
  });

  // The trap, and the reason gcTime alone is capped. TanStack schedules GC with
  // setTimeout(..., gcTime); above 2^31-1 ms the 32-bit timer overflows and fires almost
  // immediately, so a "longer" gcTime evicts every inactive query within a millisecond -- the exact
  // opposite of what it reads as -- and empties what the persister then writes to disk. Caught as
  // `TimeoutOverflowWarning` on a first attempt at 30 days; browsers are silent.
  it('keeps gcTime under the 32-bit setTimeout ceiling, or GC fires instantly instead of never', () => {
    expect(gcTime()).toBeLessThan(MAX_SAFE_TIMEOUT_MS);
  });

  // maxAge is a plain `Date.now() - timestamp` comparison with no timer, so it is deliberately NOT
  // bounded by that ceiling. This pins the asymmetry so nobody "fixes" the inconsistency by
  // dragging maxAge back down.
  it('does not apply the timer ceiling to maxAge, which uses no timer', () => {
    expect(persistOptions.maxAge).toBeGreaterThan(MAX_SAFE_TIMEOUT_MS);
  });

  // Age is not staleness: a restored entry is still revalidated the moment there is a network.
  it('still revalidates restored data promptly -- a longer maxAge is not a longer staleTime', () => {
    expect(queryClient.getDefaultOptions().queries.staleTime).toBe(60 * 1000);
  });
});

describe('shouldDehydrateQuery (lie-fi persisted-cache gap)', () => {
  it('persists a query in the normal success state (unchanged default behavior)', () => {
    const query = { state: { status: 'success', data: ['a'] } };
    expect(shouldDehydrateQuery(query)).toBe(true);
  });

  it('still persists a query whose last background refetch failed, as long as it still has data -- the regression this closes', () => {
    const query = { state: { status: 'error', data: ['a', 'b'] } };
    expect(shouldDehydrateQuery(query)).toBe(true);
  });

  it('does not persist a query with no data yet (pending / never successfully fetched)', () => {
    const query = { state: { status: 'pending', data: undefined } };
    expect(shouldDehydrateQuery(query)).toBe(false);

    const erroredWithNoData = { state: { status: 'error', data: undefined } };
    expect(shouldDehydrateQuery(erroredWithNoData)).toBe(false);
  });

  it('end-to-end: a query with good data survives a dehydrate -> hydrate round trip on a fresh client even after a failed background refetch, using the app\'s real persistOptions', async () => {
    const client = new QueryClient();
    const key = ['history', 7];

    // A normal successful fetch while online.
    await client.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve(['workout-A', 'workout-B']) });

    // Lie-fi: a background refetch (window focus / offline-cache-warm cycle) fires against the
    // now-unreachable backend and fails. Per TanStack's default reducer this flips status ->
    // 'error' but leaves `data` untouched in memory.
    await client
      .fetchQuery({ queryKey: key, queryFn: () => Promise.reject(new Error('Failed to fetch')), retry: false })
      .catch(() => {});
    expect(client.getQueryCache().find({ queryKey: key }).state.status).toBe('error');

    // A silent forced reload lands right now (swUpdate.js's tryForceUpdate, triggered by an
    // ordinary section/person switch): dehydrate what the persister would have written to
    // IndexedDB on its next throttled tick, then hydrate a brand-new client from it -- what boot
    // does on the next page load.
    const dehydrated = dehydrate(client, persistOptions.dehydrateOptions);
    const freshClientAfterReload = new QueryClient();
    hydrate(freshClientAfterReload, dehydrated);

    expect(freshClientAfterReload.getQueryData(key)).toEqual(['workout-A', 'workout-B']);
  });

  // Why offlineCacheWarm needs `refreshAfterRestore` (issue #146). Restoring preserves
  // dataUpdatedAt, so a rehydrated entry can be simultaneously WRONG (the persister's 1s throttle
  // never wrote the last change) and FRESH (its timestamp is seconds old). Freshness then
  // suppresses the very refetch that would repair it. This is a characterization test: it still
  // passes after the fix, because the fix is in the warm rather than in staleness itself.
  it('a restored entry is treated as fresh, so staleness alone will not repair a snapshot the persister missed', async () => {
    const key = queryKeys.routines(7);
    const appDefaults = { defaultOptions: queryClient.getDefaultOptions() };

    // offlineCacheWarm at login, before any routine exists.
    const client = new QueryClient(appDefaults);
    await client.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve([]) });

    // The persister's throttled tick captures the empty list...
    const persistedBeforeCreate = dehydrate(client, persistOptions.dehydrateOptions);
    // ...then a routine is created, and a reload lands before the next tick.
    const afterReload = new QueryClient(appDefaults);
    hydrate(afterReload, persistedBeforeCreate);

    expect(afterReload.getQueryData(key)).toEqual([]);
    const restored = afterReload.getQueryCache().find({ queryKey: key });
    expect(restored.isStaleByTime(60 * 1000)).toBe(false); // fresh -> nothing refetches it
    expect(restored.isStaleByTime(0)).toBe(true); // control: the window really is time-bounded
  });
});

describe('registerOfflineMutationDefaults dispatches to the right endpoint', () => {
  let client;
  beforeEach(() => {
    vi.clearAllMocks();
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
    logSetIntoSession.mockResolvedValue({ isPR: false, best: null, session: { id: 2 }, set: { id: 2 } });
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });

  function dispatch(variables) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
      mutationKey: LOG_SET_MUTATION_KEY,
    });
    return observer.mutate(variables);
  }

  it('a live set posts to the person live-sets endpoint', async () => {
    await dispatch({ mode: 'live', personId: 7, exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k1', clientLoggedAt: 't' });
    expect(logLiveSet).toHaveBeenCalledWith(7, expect.objectContaining({ exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k1' }));
    expect(logSetIntoSession).not.toHaveBeenCalled();
  });

  // Phase 1d: a live set carries its routine run, so the server opens the run from it however
  // late the set lands. A set added to a past workout joins no run.
  it('a live set carries its routine run; a past-workout set never does', async () => {
    const routineRun = { key: 'run-1', routineId: 4, routineName: 'Push Day', startedAt: 't0', stepId: 9 };
    await dispatch({ mode: 'live', personId: 7, exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k3', clientLoggedAt: 't', routineRun });
    await dispatch({ mode: 'session', sessionId: 42, personId: 7, exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k4', clientLoggedAt: 't', routineRun });
    await dispatch({ mode: 'live', personId: 7, exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k5', clientLoggedAt: 't' });

    expect(logLiveSet.mock.calls[0][1].routineRun).toEqual(routineRun);
    expect(logSetIntoSession.mock.calls[0][1]).not.toHaveProperty('routineRun');
    // A set queued by a build from before runs has none, and sends none.
    expect(logLiveSet.mock.calls[1][1]).not.toHaveProperty('routineRun');
  });

  it('a set logged into a specific session posts to the session endpoint', async () => {
    await dispatch({ mode: 'session', sessionId: 42, personId: 7, exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k2', clientLoggedAt: 't' });
    expect(logSetIntoSession).toHaveBeenCalledWith(42, expect.objectContaining({ exerciseId: 3, idempotencyKey: 'k2' }));
    expect(logLiveSet).not.toHaveBeenCalled();
  });

  // The PRs board and Trends used to have their own server keys here, each invalidated (cancel first,
  // against a first-load race) after every set write. Both are derived on the device from `history`
  // now (hooks/useStatsFromHistory.js), so a set write reaching them IS refreshHistory -- whose
  // first-load race is pinned in the refreshHistory block below ("replaces a fetch still in flight
  // from before the write, even when that fetch finishes last"). Their derivation is proven equal to
  // the server's by
  // utils/statsFromHistory.test.js.

  // The same rule, for the count of what the Free-tier window is hiding. It is derived from logged
  // sets like history, and the flow that makes it load-bearing rather than tidy is the
  // exact one the notice exists for: logging a set into an out-of-window past session is how the
  // count goes 0 -> 1. Left out of this handler, History would keep rendering a stale "nothing is
  // hidden" for a minute after the person watched their workout disappear.
  it('marks the hidden-workout count stale after a set is logged', async () => {
    const forPerson = queryKeys.historyWindow(7);
    const otherPerson = queryKeys.historyWindow(99);
    for (const key of [forPerson, otherPerson]) {
      client.setQueryData(key, { windowStart: null, hiddenSessions: 0, earliestHiddenAt: null });
    }
    const isStale = (key) => client.getQueryState(key).isInvalidated;

    await dispatch({ mode: 'session', sessionId: 42, personId: 7, exerciseId: 3, weight: 100, reps: 5, idempotencyKey: 'k4', clientLoggedAt: 't' });

    expect(isStale(forPerson)).toBe(true);
    expect(isStale(otherPerson)).toBe(false);
  });

  // The person's own list ("Previously Logged"): refreshed when a set lands for an exercise it does
  // not hold yet, because the refresh on the way back to the picker can be answered before the set
  // existed (log-starters.spec.ts reproduces that in a browser). Never for an exercise already
  // listed, and never over a list holding an exercise still being created, which a refetch would
  // drop until its own create lands.
  describe("the person's own list", () => {
    const listKey = queryKeys.personExercises(7);
    const logFor = (exerciseId) => dispatch({ personId: 7, exerciseId, weight: 0, reps: 5, idempotencyKey: `k-${exerciseId}`, clientLoggedAt: 't' });

    it('is refreshed when the set puts a new exercise on it', async () => {
      client.setQueryData(listKey, []);
      await logFor(3);
      expect(client.getQueryState(listKey).isInvalidated).toBe(true);
    });

    it('is left alone for an exercise already on it', async () => {
      client.setQueryData(listKey, [{ id: 3, name: 'Push-up' }]);
      await logFor(3);
      expect(client.getQueryState(listKey).isInvalidated).toBe(false);
    });

    it('is left alone while it holds an exercise still being created', async () => {
      client.setQueryData(listKey, [{ id: 'temp-exercise-abc', name: 'Zorp Curl' }]);
      await logFor(3);
      expect(client.getQueryState(listKey).isInvalidated).toBe(false);
    });

    it('is never built when nothing is cached', async () => {
      await logFor(3);
      expect(client.getQueryState(listKey)).toBeUndefined();
    });
  });
});

describe('dependent writes guard against an unresolved temp exercise id', () => {
  let client;
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearExerciseIdMap();
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });
  afterEach(async () => {
    await clearExerciseIdMap();
  });

  function dispatch(variables) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
      mutationKey: LOG_SET_MUTATION_KEY,
    });
    return observer.mutate(variables);
  }

  // Put the create this dependent write is waiting on into the cache, still pending.
  //
  // `scope: undefined` is deliberate and is the one artificial thing here: in the app both writes
  // share OUTBOX_SCOPE_ID, so a pending create BLOCKS the dependent from running at all -- which is
  // the serialization that makes the whole outbox work, and is covered by its own tests. Keeping
  // the scope here would simply deadlock this test, proving nothing about the thing under test,
  // which is the resolver's verdict on its dependency.
  //
  // It also says something worth knowing: because of that serialization, by the time a dependent's
  // mutationFn actually runs in production its create has almost always already settled -- so the
  // retryable branch below is a safety net rather than the common path. It still has to be right,
  // because treating a create that CAN still run as unrecoverable would discard a good write.
  function queuePendingCreate(tempId, { terminal = false } = {}) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(CREATE_EXERCISE_MUTATION_KEY),
      mutationKey: CREATE_EXERCISE_MUTATION_KEY,
      scope: undefined,
      retry: false,
    });
    addExercise.mockImplementation(
      terminal
        ? () => Promise.reject(Object.assign(new Error('over quota'), { status: 403 }))
        : () => new Promise(() => {}),
    );
    return observer.mutate({ name: 'Bench', trackingType: 'strength', tempId, personId: 7, idempotencyKey: 'ck' }).catch(() => {});
  }

  it('throws a status-less (retryable) error instead of posting a raw temp id, and never calls the API', async () => {
    const tempId = newTempExerciseId();
    // The create is still queued and could still run, so waiting is exactly right.
    queuePendingCreate(tempId);

    let caughtError;
    await dispatch({ mode: 'live', personId: 7, exerciseId: tempId, weight: 100, reps: 5, idempotencyKey: 'k3', clientLoggedAt: 't' }).catch(
      (error) => {
        caughtError = error;
      },
    );

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError.status).toBeUndefined();
    // shouldRetryWrite must treat this as transient (no `.status`), not as a definitive 4xx --
    // that's what makes it requeue/retry rather than surface as a stuck failure.
    expect(caughtError.terminal).toBe(false);
    expect(shouldRetryWrite(0, caughtError)).toBe(true);
    expect(logLiveSet).not.toHaveBeenCalled();
  });

  // The anti-wedge backstop. With no create left in the cache the mapping can never arrive, so
  // retrying is not "waiting for a dependency" -- it is holding the one serial outbox scope
  // forever, which stops every write behind it including ones made later while fully online.
  // Note this ends RETRIES only: the write is still in the cache, so it is still persisted and
  // still listed. See docs/incidents/2026-09-04-outbox-wedged-by-orphaned-edit.md.
  it('is TERMINAL, not retryable, once the create it depends on is gone from the cache', async () => {
    const tempId = newTempExerciseId();
    let caughtError;
    await dispatch({ mode: 'live', personId: 7, exerciseId: tempId, weight: 100, reps: 5, idempotencyKey: 'k3b', clientLoggedAt: 't' }).catch(
      (error) => {
        caughtError = error;
      },
    );

    expect(caughtError.status).toBeUndefined();
    expect(caughtError.terminal).toBe(true);
    expect(shouldRetryWrite(0, caughtError)).toBe(false);
    expect(logLiveSet).not.toHaveBeenCalled();
  });

  // The second, previously-unreported wedge: an exercise create rejected with a definitive 4xx (a
  // quota 403, a 400 on an unknown trackingType) never records a mapping, so every set queued
  // against its temp id would otherwise retry forever behind it.
  it('is TERMINAL once the create it depends on has itself terminally failed', async () => {
    const tempId = newTempExerciseId();
    await queuePendingCreate(tempId, { terminal: true });
    await vi.waitFor(() =>
      expect(
        client.getMutationCache().getAll().some((m) => m.options.mutationKey?.[0] === 'createExercise' && m.state.status === 'error'),
      ).toBe(true),
    );

    let caughtError;
    await dispatch({ mode: 'live', personId: 7, exerciseId: tempId, weight: 100, reps: 5, idempotencyKey: 'k3c', clientLoggedAt: 't' }).catch(
      (error) => {
        caughtError = error;
      },
    );

    expect(caughtError.terminal).toBe(true);
    expect(shouldRetryWrite(0, caughtError)).toBe(false);
    expect(logLiveSet).not.toHaveBeenCalled();
  });

  it('resolves and dispatches normally once the create has synced and mapped the id', async () => {
    const tempId = newTempExerciseId();
    setExerciseIdMapping(tempId, 555);

    await dispatch({ mode: 'live', personId: 7, exerciseId: tempId, weight: 100, reps: 5, idempotencyKey: 'k4', clientLoggedAt: 't' });

    expect(logLiveSet).toHaveBeenCalledWith(7, expect.objectContaining({ exerciseId: 555 }));
  });
});

// LOG_SET's onSettled recording the temp->real SET id mapping -- this is what lets an EDIT_SET
// queued against a still-syncing set's tempId resolve once the create lands (see the next describe
// block and offlineSetEdits.js's redesign away from mutating the queued create in place).
describe('logSet onSettled records the temp->real set id mapping', () => {
  let client;
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearSetIdMap();
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });
  afterEach(async () => {
    await clearSetIdMap();
  });

  function dispatch(variables) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
      mutationKey: LOG_SET_MUTATION_KEY,
    });
    return observer.mutate(variables);
  }

  it('maps tempId -> the real set id returned by the server on success', async () => {
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 4242 } });

    await dispatch({ mode: 'live', personId: 7, exerciseId: 3, weight: 100, reps: 5, tempId: 'optimistic-abc', idempotencyKey: 'k5', clientLoggedAt: 't' });

    expect(_getMappingForTest('optimistic-abc')).toBe(4242);
  });

  it('does not record a mapping when the write fails', async () => {
    logLiveSet.mockRejectedValueOnce({ status: 500 });

    await dispatch({ mode: 'live', personId: 7, exerciseId: 3, weight: 100, reps: 5, tempId: 'optimistic-def', idempotencyKey: 'k6', clientLoggedAt: 't' }).catch(() => {});

    expect(_getMappingForTest('optimistic-def')).toBeUndefined();
  });
});

describe('EDIT_SET guards against an unresolved temp set id (a set logged offline, not yet synced)', () => {
  let client;
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearSetIdMap();
    editSet.mockResolvedValue({ id: 1, weight: 140, reps: 3 });
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });
  afterEach(async () => {
    await clearSetIdMap();
  });

  function dispatch(variables) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(EDIT_SET_MUTATION_KEY),
      mutationKey: EDIT_SET_MUTATION_KEY,
    });
    return observer.mutate(variables);
  }

  // The create this edit targets, still queued -- the ordinary "edit a set you just logged
  // offline" state, where waiting is exactly right. `scope: undefined` for the same reason as the
  // exercise block above: with the real shared scope a pending create blocks the edit from running
  // at all, which would deadlock this test rather than exercise the resolver's verdict.
  function queuePendingLogSet(tempId) {
    logLiveSet.mockImplementation(() => new Promise(() => {}));
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
      mutationKey: LOG_SET_MUTATION_KEY,
      scope: undefined,
      retry: false,
    });
    observer.mutate({ mode: 'live', personId: 7, exerciseId: 3, weight: 135, reps: 5, tempId, idempotencyKey: 'ik', clientLoggedAt: 't' }).catch(() => {});
  }

  it('throws a status-less (retryable) error instead of posting a raw temp id, and never calls the API', async () => {
    queuePendingLogSet('optimistic-not-synced-yet');

    let caughtError;
    await dispatch({ setId: 'optimistic-not-synced-yet', weight: 140, reps: 3, personId: 7, sessionId: null, exerciseId: 3, exerciseName: 'Squat' }).catch((error) => {
      caughtError = error;
    });

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError.status).toBeUndefined();
    expect(caughtError.terminal).toBe(false);
    expect(shouldRetryWrite(0, caughtError)).toBe(true);
    expect(editSet).not.toHaveBeenCalled();
  });

  // The reported bug, at the retry-policy layer: delete the unsynced set and its create is gone,
  // so this edit's tempId can never map. Retrying it forever is what wedged the whole outbox.
  it('is TERMINAL, not retryable, once the create it edits is gone from the cache', async () => {
    let caughtError;
    await dispatch({ setId: 'optimistic-cancelled', weight: 140, reps: 3, personId: 7, sessionId: null, exerciseId: 3, exerciseName: 'Squat' }).catch((error) => {
      caughtError = error;
    });

    expect(caughtError.status).toBeUndefined();
    expect(caughtError.terminal).toBe(true);
    expect(shouldRetryWrite(0, caughtError)).toBe(false);
    expect(editSet).not.toHaveBeenCalled();
  });

  // Mirrors DELETE_SET: the row is gone, so there is nothing left to apply the edit to and the end
  // state is already reached. A 404 requires the server to have ANSWERED -- a down, cold or
  // timing-out backend produces a rejected fetch or a 5xx, never this -- so no degraded condition
  // can reach this branch.
  it('treats a 404 (the set was deleted elsewhere) as done rather than a stuck error', async () => {
    editSet.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));

    await expect(
      dispatch({ setId: 999, weight: 140, reps: 3, personId: 7, sessionId: 10, exerciseId: 3, exerciseName: 'Squat' }),
    ).resolves.toBeNull();
  });

  it('resolves and dispatches normally once the create has synced and mapped the id', async () => {
    setSetIdMapping('optimistic-now-synced', 4242);

    await dispatch({ setId: 'optimistic-now-synced', weight: 140, reps: 3, personId: 7, sessionId: null, exerciseId: 3, exerciseName: 'Squat' });

    expect(editSet).toHaveBeenCalledWith(4242, { weight: 140, reps: 3 });
  });

  it('a real numeric setId (an already-synced set) passes through unchanged', async () => {
    await dispatch({ setId: 999, weight: 140, reps: 3, personId: 7, sessionId: 10, exerciseId: 3, exerciseName: 'Squat' });

    expect(editSet).toHaveBeenCalledWith(999, { weight: 140, reps: 3 });
  });
});

// The half that made an applied correction look like data loss. An edit queued while the set's
// session did not exist yet carries `sessionId: null` FOREVER -- contextSessionId stays null for a
// person's entire outage -- so reconciling on `vars.sessionId` marked an empty, unobserved key
// stale while the row on screen was read from the real session's key, which LOG_SET's own onSettled
// had just seeded with the PRE-EDIT value and left fresh. The edit was on the server the whole
// time; nothing ever refetched it. Measured 13/32 in the two degraded modes before this fix, 0/48
// after (and 0/32 before the reconciliation this races was introduced, in #181).
//
// Against the real cache, not a spy on invalidateQueries, so it also proves the key SHAPE matches
// what ExerciseDetail actually reads -- a spy would happily pass on a key nothing observes, which
// is precisely the bug.
describe('EDIT_SET reconciles against the session the server reports, not the one captured at dispatch', () => {
  let client;
  beforeEach(async () => {
    vi.clearAllMocks();
    await clearSetIdMap();
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });
  afterEach(async () => {
    await clearSetIdMap();
  });

  function dispatchEdit(variables) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(EDIT_SET_MUTATION_KEY),
      mutationKey: EDIT_SET_MUTATION_KEY,
    });
    return observer.mutate(variables);
  }

  const isStale = (client_, key) => client_.getQueryState(key).isInvalidated;

  it('invalidates the REAL session key when the edit was queued before the session existed', async () => {
    // WorkoutSetDto carries sessionId, so the response is the one reliable source for it here.
    editSet.mockResolvedValue({ id: 4242, sessionId: 42, exerciseId: 3, weight: 10, reps: 8 });
    setSetIdMapping('optimistic-queued-offline', 4242);

    const realKey = queryKeys.sessionSets(42, 3);
    const realSummary = queryKeys.exerciseSummary(7, 3, 42);
    client.setQueryData(realKey, [{ id: 4242, weight: 0, reps: 8 }]);
    client.setQueryData(realSummary, { stub: true });

    // Exactly what EditSetModal dispatches for a set logged before any session existed.
    await dispatchEdit({ setId: 'optimistic-queued-offline', weight: 10, reps: 8, personId: 7, sessionId: null, exerciseId: 3, exerciseName: 'Squat' });

    expect(isStale(client, realKey)).toBe(true);
    expect(isStale(client, realSummary)).toBe(true);
  });

  it('still invalidates correctly for an already-synced set, where the captured id was right all along', async () => {
    editSet.mockResolvedValue({ id: 999, sessionId: 10, exerciseId: 3, weight: 10, reps: 8 });

    const key = queryKeys.sessionSets(10, 3);
    client.setQueryData(key, [{ id: 999, weight: 0, reps: 8 }]);

    await dispatchEdit({ setId: 999, weight: 10, reps: 8, personId: 7, sessionId: 10, exerciseId: 3, exerciseName: 'Squat' });

    expect(isStale(client, key)).toBe(true);
  });

  it('falls back to the captured id when the server answered without one', async () => {
    // Not a shape the backend produces today, but the fallback is what keeps an already-synced
    // edit reconciling if it ever stops carrying sessionId -- worth pinning rather than assuming.
    editSet.mockResolvedValue({ id: 999, weight: 10, reps: 8 });

    const key = queryKeys.sessionSets(10, 3);
    client.setQueryData(key, [{ id: 999, weight: 0, reps: 8 }]);

    await dispatchEdit({ setId: 999, weight: 10, reps: 8, personId: 7, sessionId: 10, exerciseId: 3, exerciseName: 'Squat' });

    expect(isStale(client, key)).toBe(true);
  });

  // Person scoping is not incidental here: reconcileSetChange also invalidates prs/history/trends,
  // and those are per-person keys.
  it('does not invalidate another person\'s session sets', async () => {
    editSet.mockResolvedValue({ id: 4242, sessionId: 42, exerciseId: 3, weight: 10, reps: 8 });
    setSetIdMapping('optimistic-queued-offline', 4242);

    const otherPersonsSets = queryKeys.sessionSets(77, 3);
    client.setQueryData(queryKeys.sessionSets(42, 3), [{ id: 4242, weight: 0, reps: 8 }]);
    client.setQueryData(otherPersonsSets, [{ id: 5, weight: 50, reps: 5 }]);

    await dispatchEdit({ setId: 'optimistic-queued-offline', weight: 10, reps: 8, personId: 7, sessionId: null, exerciseId: 3, exerciseName: 'Squat' });

    expect(isStale(client, otherPersonsSets)).toBe(false);
  });
});

// These three exercise the app's singleton client (its defaults are already registered at module
// load with the real shouldRetryWrite policy), the same way UserMenu.test.jsx does -- flushOutbox,
// clearOutboxMutations, and resetQueryCache all operate on that singleton, not a client parameter.
describe('flushOutbox / clearOutboxMutations / resetQueryCache (singleton client)', () => {
  function dispatchOnSingleton(variables, extraOptions = {}) {
    const observer = new MutationObserver(queryClient, {
      ...queryClient.getMutationDefaults(LOG_SET_MUTATION_KEY),
      mutationKey: LOG_SET_MUTATION_KEY,
      ...extraOptions,
    });
    observer.mutate(variables).catch(() => {});
    return observer;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    // flushOutbox is gated on an authenticated session (see queryClient.js) -- these tests are all
    // exercising the REPLAY mechanics assuming a logged-in user; the no-token gate itself is
    // covered separately below.
    setAuthToken('test-token');
  });

  afterEach(() => {
    // Drop everything WITHOUT resuming/settling it -- resuming would fire a real request in jsdom.
    queryClient.getMutationCache().clear();
    queryClient.getQueryCache().clear();
    onlineManager.setOnline(true);
    setAuthToken(null);
  });

  it('flushOutbox resumes paused (offline-queued) mutations', async () => {
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
    onlineManager.setOnline(false);
    dispatchOnSingleton({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'flush-paused', clientLoggedAt: 't' });
    await vi.waitFor(() =>
      expect(queryClient.getMutationCache().getAll().filter((m) => m.state.isPaused)).toHaveLength(1),
    );

    onlineManager.setOnline(true);
    await flushOutbox();

    expect(logLiveSet).toHaveBeenCalledWith(7, expect.objectContaining({ idempotencyKey: 'flush-paused' }));
  });

  it('flushOutbox re-dispatches a write stuck in a terminal error state (nothing left to resume on its own)', async () => {
    logLiveSet.mockRejectedValueOnce({ status: 500 }).mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
    dispatchOnSingleton(
      { mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'flush-errored', clientLoggedAt: 't' },
      { retry: false },
    );
    await vi.waitFor(() => {
      const [mutation] = queryClient.getMutationCache().getAll();
      expect(mutation.state.status).toBe('error');
    });

    await flushOutbox();

    await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalledTimes(2));
    expect(logLiveSet).toHaveBeenLastCalledWith(7, expect.objectContaining({ idempotencyKey: 'flush-errored' }));
  });

  // Regression test: flushOutbox used to restart a stuck write by removing it and dispatching a
  // brand-new mutation, which always registers at the END of the shared outbox scope's array --
  // the thing that actually governs replay order (TanStack's scope FIFO is registration order,
  // not submittedAt). That could let a write stuck behind a dependency (e.g. a log-set against a
  // not-yet-synced exercise) jump ahead of writes genuinely submitted later. Restarting the SAME
  // object in place (`m.execute(...)`) never changes its array position.
  it('flushOutbox restarts a stuck (terminal-error) mutation in place, without moving it in the shared scope', async () => {
    logLiveSet.mockRejectedValueOnce({ status: 500 });
    dispatchOnSingleton(
      { mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'stuck-in-place', clientLoggedAt: 't' },
      { retry: false },
    );
    await vi.waitFor(() => {
      const [mutation] = queryClient.getMutationCache().getAll();
      expect(mutation.state.status).toBe('error');
    });
    const [before] = queryClient.getMutationCache().getAll();

    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
    await flushOutbox();

    const [after] = queryClient.getMutationCache().getAll();
    expect(after).toBe(before); // same object -- its scope-array slot never moved.
    await vi.waitFor(() => expect(after.state.status).toBe('success'));
  });

  // Was: "flushOutbox preserves the original submittedAt of a restarted stuck write, for correct
  // ordering on a later restore" -- that capture-and-restore dance is now deleted from flushOutbox
  // entirely (see the comment above it). The invariant a LATER restoreOutbox depends on is that
  // whatever ordering key a write carries survives a flushOutbox restart untouched -- previously
  // that required manually saving/restoring submittedAt around execute() (since execute() itself
  // re-stamps it); now it's true for free, because enqueueSeq lives in `variables`, which execute()
  // never touches at all.
  it('flushOutbox preserves enqueueSeq (the ordering key a later restore depends on) across a restart, with no special-case handling needed', async () => {
    logLiveSet.mockRejectedValueOnce({ status: 500 });
    dispatchOnSingleton(
      { mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'stuck-seq', clientLoggedAt: 't', enqueueSeq: 7 },
      { retry: false },
    );
    await vi.waitFor(() => {
      const [mutation] = queryClient.getMutationCache().getAll();
      expect(mutation.state.status).toBe('error');
    });

    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
    await flushOutbox();

    const [restarted] = queryClient.getMutationCache().getAll();
    expect(restarted.state.variables.enqueueSeq).toBe(7);
    await vi.waitFor(() => expect(restarted.state.status).toBe('success'));
  });

  it('flushOutbox leaves a mid-retry (pending, not paused) write alone rather than double-firing it', async () => {
    logLiveSet.mockReturnValue(new Promise(() => {})); // never resolves -- stays pending
    dispatchOnSingleton({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'flush-pending', clientLoggedAt: 't' });
    await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalledTimes(1));

    await flushOutbox();

    expect(logLiveSet).toHaveBeenCalledTimes(1);
  });

  it('clearOutboxMutations evicts every outbox-scoped mutation from the live cache', async () => {
    onlineManager.setOnline(false);
    dispatchOnSingleton({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'clear-me', clientLoggedAt: 't' });
    await vi.waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(1));

    clearOutboxMutations();

    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it('resetQueryCache clears the query cache but preserves queued outbox mutations (the regression this fixes)', async () => {
    onlineManager.setOnline(false);
    dispatchOnSingleton({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'survive-reset', clientLoggedAt: 't' });
    await vi.waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(1));
    queryClient.setQueryData(['some-query'], 'cached-value');

    resetQueryCache();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(1);
    expect(queryClient.getMutationCache().getAll()[0].state.variables).toMatchObject({ idempotencyKey: 'survive-reset' });
  });

  // The login-loop bug: flushOutbox used to fire regardless of whether there was a session to
  // replay against. A queued write dispatched with no Authorization header 401s, and that 401 can
  // itself tear down a session that a moment later DOES have a valid token -- turning a handful of
  // stale queued writes into a bounce-to-/login loop. flushOutbox is the single choke point every
  // replay trigger (reconnect, boot restore, post-login, the offline banner's "Go back online")
  // funnels through, so gating it here closes the loop everywhere at once.
  describe('flushOutbox requires an authenticated session', () => {
    it('does nothing (no network call) when there is no auth token', async () => {
      logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
      onlineManager.setOnline(false);
      dispatchOnSingleton({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'no-token', clientLoggedAt: 't' });
      await vi.waitFor(() =>
        expect(queryClient.getMutationCache().getAll().filter((m) => m.state.isPaused)).toHaveLength(1),
      );

      setAuthToken(null);
      onlineManager.setOnline(true);
      const resumed = await flushOutbox();

      expect(logLiveSet).not.toHaveBeenCalled();
      expect(resumed).toEqual([]);
      // Still paused -- nothing was resumed or dispatched, so nothing was lost either.
      expect(queryClient.getMutationCache().getAll().filter((m) => m.state.isPaused)).toHaveLength(1);
    });

    it('replays normally once a token is present again', async () => {
      logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
      onlineManager.setOnline(false);
      dispatchOnSingleton({ mode: 'live', personId: 7, exerciseId: 1, weight: 100, reps: 5, idempotencyKey: 'token-returns', clientLoggedAt: 't' });
      await vi.waitFor(() =>
        expect(queryClient.getMutationCache().getAll().filter((m) => m.state.isPaused)).toHaveLength(1),
      );

      setAuthToken(null);
      onlineManager.setOnline(true);
      await flushOutbox();
      expect(logLiveSet).not.toHaveBeenCalled();

      setAuthToken('fresh-token');
      await flushOutbox();
      expect(logLiveSet).toHaveBeenCalledWith(7, expect.objectContaining({ idempotencyKey: 'token-returns' }));
    });
  });
});

// The display counterpart to shouldRetryWrite: which not-yet-synced writes a screen must keep
// showing. Shared by ExerciseDetail's row list and useSessionEntries' "This workout" list so
// the two can't drift -- they did, and a lie-fi write that exhausted its retries vanished from one
// while still showing on the other and still counting in the outbox badge.
describe('isUnsyncedWrite', () => {
  it('keeps a write paused offline', () => {
    expect(isUnsyncedWrite({ status: 'pending' })).toBe(true);
  });

  it('keeps a write whose retries have settled into a transient error', () => {
    // The lie-fi case: unreachable server, retries exhausted for now, but flushOutbox will restart
    // it on reconnect and shouldRetryWrite never gives up on a 5xx/statusless failure.
    expect(isUnsyncedWrite({ status: 'error', errorStatus: 503 })).toBe(true);
    expect(isUnsyncedWrite({ status: 'error', errorStatus: undefined })).toBe(true);
  });

  it('drops a write that landed', () => {
    expect(isUnsyncedWrite({ status: 'success' })).toBe(false);
  });

  it('drops a write the server definitively rejected', () => {
    // A real 4xx is the server's answer; onError has already rolled the optimistic row back.
    expect(isUnsyncedWrite({ status: 'error', errorStatus: 400 })).toBe(false);
    expect(isUnsyncedWrite({ status: 'error', errorStatus: 422 })).toBe(false);
  });

  // 408 and 429 are included deliberately: they are the two 4xx codes that explicitly mean "try
  // again", and they are exactly where these predicates used to disagree -- shouldRetryWrite kept
  // retrying while isUnsyncedWrite (a bare 400-499 range check) called the write already-delivered,
  // so the logout guard would have discarded it with no warning. A boundary test that samples only
  // 399/400/499/500 cannot see that, which is why it did not.
  it('agrees with shouldRetryWrite on which 4xx codes are still retrying', () => {
    for (const status of [399, 400, 408, 429, 499, 500]) {
      const stillRetrying = shouldRetryWrite(1, { status });
      expect(isUnsyncedWrite({ status: 'error', errorStatus: status })).toBe(stillRetrying);
    }
  });

  // The other half of the same agreement: whatever shouldRetryWrite has stopped retrying is what
  // the UI is allowed to call dead, with 401 held back because a forced sign-out preserves the
  // outbox and replays it after the next login.
  it('isDeadWrite is the exact complement of "still retrying", minus the recoverable 401', () => {
    for (const status of [400, 403, 404, 422]) {
      expect(shouldRetryWrite(1, { status })).toBe(false);
      expect(isDeadWrite({ status: 'error', errorStatus: status })).toBe(true);
    }
    for (const status of [408, 429, 500, 503, undefined]) {
      expect(shouldRetryWrite(1, { status })).toBe(true);
      expect(isDeadWrite({ status: 'error', errorStatus: status })).toBe(false);
    }
    expect(isDeadWrite({ status: 'error', errorStatus: 401 })).toBe(false);
  });
});

// Asked before a whole workout is deleted.
describe('hasUnsyncedWrites', () => {
  afterEach(() => onlineManager.setOnline(true));

  it("is true only for the person whose write is still waiting, and false once it lands", async () => {
    const client = new QueryClient();
    registerOfflineMutationDefaults(client, { retry: false });
    logLiveSet.mockResolvedValue({ id: 1, sessionId: 5 });
    expect(hasUnsyncedWrites(client, 7)).toBe(false);

    onlineManager.setOnline(false);
    new MutationObserver(client, { mutationKey: LOG_SET_MUTATION_KEY })
      .mutate({ personId: 7, exerciseId: 42, weight: 100, reps: 5, unit: 'lb', editingSessionId: null, clientGeneratedId: 'c1' })
      .catch(() => {});
    expect(hasUnsyncedWrites(client, 7)).toBe(true);
    expect(hasUnsyncedWrites(client, 8)).toBe(false);

    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await vi.waitFor(() => expect(hasUnsyncedWrites(client, 7)).toBe(false));
  });
});


// The first set of a workout used to vanish for two sequential round trips: it left
// ExerciseDetail's pendingBeforeSession the instant the mutation reported success, while
// contextSessionId was still null and sessionSets had never been fetched under the just-created
// session's key. onSettled now reconciles straight from the response instead.
//
// The degraded-conditions block below is the load-bearing half of this suite: it proves the new
// writes are UNREACHABLE unless the server actually answered with a body.
// A set (or edit, or note) written against a just-created exercise carries its TEMP id, but the
// screen reads the REAL id's keys from the moment the create lands -- which is always before the
// dependent write succeeds. Every key these handlers seed or invalidate must therefore be the real
// one. docs/incidents/2026-11-24-new-exercise-sets-vanish-on-reconnect.md. Asserted against a real
// cache, never a spy on invalidateQueries (frontend-core.md, "Invalidate the key the screen READS").
describe('writes against a just-created exercise reconcile the REAL exercise id\'s keys', () => {
  let client;
  const PERSON = 7;
  const REAL = 214;
  const SESSION = { id: 55, startedAt: '2026-11-24T10:00:00Z', endedAt: null, manual: false };
  const SET1 = { id: 1, sessionId: 55, exerciseId: REAL, weight: 50, reps: 10, durationSeconds: null, unit: 'lb', createdAt: 't1', restSeconds: null };
  const SET2 = { id: 2, sessionId: 55, exerciseId: REAL, weight: 60, reps: 10, durationSeconds: null, unit: 'lb', createdAt: 't2', restSeconds: 0 };
  let tempId;

  beforeEach(async () => {
    vi.clearAllMocks();
    await clearSetIdMap();
    await clearExerciseIdMap();
    localStorage.clear();
    tempId = newTempExerciseId();
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });
  afterEach(async () => {
    await clearSetIdMap();
    await clearExerciseIdMap();
    localStorage.clear();
  });

  function run(key, variables) {
    const observer = new MutationObserver(client, { ...client.getMutationDefaults(key), mutationKey: key });
    return observer.mutate(variables);
  }
  const logSet = (overrides = {}) =>
    run(LOG_SET_MUTATION_KEY, {
      mode: 'live', personId: PERSON, exerciseId: tempId, weight: 60, reps: 10,
      tempId: 'optimistic-2', idempotencyKey: 'k2', clientLoggedAt: 't2', sessionId: null,
      ...overrides,
    });
  const isStale = (key) => client.getQueryState(key)?.isInvalidated;

  // The reported bug, exactly: the screen's list (real key) was fetched after set 1 landed and holds
  // only set 1; set 2 -- queued offline under the temp id -- then lands. Also the upgrade path: a set
  // queued by an older build has this same shape (the temp id in its variables) and replays through
  // this handler, with the mapping restored from IndexedDB.
  it('a set queued under the temp id lands in the list the screen reads, and refreshes it', async () => {
    setExerciseIdMapping(tempId, REAL);
    const realKey = queryKeys.sessionSets(55, REAL);
    client.setQueryData(realKey, [SET1]);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET2 });

    await logSet();

    expect(client.getQueryData(realKey)).toEqual([SET1, { ...SET2, tempId: 'optimistic-2' }]);
    expect(isStale(realKey)).toBe(true);
    expect(isStale(queryKeys.exerciseSummary(PERSON, REAL, 55))).not.toBe(false);
    // And nothing is built under the temp id, which nothing will ever read again.
    expect(client.getQueryState(queryKeys.sessionSets(55, tempId))).toBeUndefined();
  });

  it('carries the summary across under the real id too', async () => {
    setExerciseIdMapping(tempId, REAL);
    const carried = { lastSession: null, best: null };
    client.setQueryData(queryKeys.exerciseSummary(PERSON, REAL, null), carried);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET2 });

    await logSet();

    expect(client.getQueryData(queryKeys.exerciseSummary(PERSON, REAL, 55))).toEqual(carried);
  });

  // Still temp: no mapping, so mutationFn refuses to send and onSettled runs with no
  // data. No key is touched under the real id -- there is no real id -- and nothing throws.
  it('while the exercise is still temp, a failed set touches no real key', async () => {
    // (No create in this client's cache, so the unresolved-id error is the terminal one. A create
    // still queued would hold this set behind it in the serial scope and it would not run at all.)
    await expect(logSet()).rejects.toThrow(/Exercise temp-exercise-/);
    expect(logLiveSet).not.toHaveBeenCalled();
    expect(client.getQueryState(queryKeys.sessionSets(55, REAL))).toBeUndefined();
  });

  // A library exercise (or any id with no temp past) resolves to itself: the keys are exactly the
  // ones this handler always used.
  it('a set on an exercise with no temp past keys exactly as before', async () => {
    const libraryKey = queryKeys.sessionSets(55, 3);
    client.setQueryData(libraryKey, [{ ...SET1, exerciseId: 3 }]);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: { ...SET2, exerciseId: 3 } });

    await logSet({ exerciseId: 3 });

    expect(client.getQueryData(libraryKey)).toHaveLength(2);
    expect(isStale(libraryKey)).toBe(true);
  });

  it('an edit dispatched while the exercise was temp refreshes the real list', async () => {
    setExerciseIdMapping(tempId, REAL);
    editSet.mockResolvedValue({ ...SET1, weight: 55 });
    const realKey = queryKeys.sessionSets(55, REAL);
    client.setQueryData(realKey, [SET1]);

    await run(EDIT_SET_MUTATION_KEY, { setId: 1, weight: 55, reps: 10, personId: PERSON, sessionId: null, exerciseId: tempId, exerciseName: 'Zercher Squat' });

    expect(isStale(realKey)).toBe(true);
  });

  it('a note saved while the exercise was temp refreshes the real note', async () => {
    setExerciseIdMapping(tempId, REAL);
    saveLiveExerciseNote.mockResolvedValue({ sessionId: 55, exerciseId: REAL, note: 'belt on' });
    const realNote = queryKeys.sessionExerciseNote(55, REAL);
    client.setQueryData(realNote, null);

    await run(SAVE_NOTE_MUTATION_KEY, { mode: 'live', personId: PERSON, sessionId: null, exerciseId: tempId, exerciseName: 'Zercher Squat', note: 'belt on' });

    expect(isStale(realNote)).toBe(true);
  });
});

describe('logSet onSettled reconciles from the response (first-set flash)', () => {
  let client;
  const PERSON = 7;
  const EXERCISE = 3;
  const SESSION = { id: 55, startedAt: '2026-08-17T10:00:00Z', endedAt: null, manual: false };
  const SET = { id: 4242, sessionId: 55, exerciseId: 3, weight: 100, reps: 5, durationSeconds: null, unit: 'lb', createdAt: 't', restSeconds: null };

  beforeEach(async () => {
    vi.clearAllMocks();
    await clearSetIdMap();
    localStorage.clear();
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
  });
  afterEach(async () => {
    await clearSetIdMap();
    localStorage.clear();
  });

  function dispatch(overrides = {}) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
      mutationKey: LOG_SET_MUTATION_KEY,
    });
    return observer.mutate({
      mode: 'live', personId: PERSON, exerciseId: EXERCISE, weight: 100, reps: 5,
      tempId: 'optimistic-abc', idempotencyKey: 'k1', clientLoggedAt: 't', sessionId: null,
      ...overrides,
    });
  }

  // A set in a family run changes "Who's doing this?"'s ticks for everyone in the group (plan, carried
  // from 2b): every person's Routines list is refreshed once it lands, and only then.
  it("refreshes everyone's Routines when a set in a family run lands", async () => {
    for (const id of [PERSON, 99]) client.setQueryData(queryKeys.routines(id), []);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch({ routineRun: { key: 'r1', routineId: 3, groupKey: 'g1' } });

    expect(client.getQueryState(queryKeys.routines(PERSON)).isInvalidated).toBe(true);
    expect(client.getQueryState(queryKeys.routines(99)).isInvalidated).toBe(true);
  });

  it("leaves the Routines alone for a set outside a family run, or one that didn't land", async () => {
    client.setQueryData(queryKeys.routines(99), []);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });
    await dispatch({ routineRun: { key: 'r1', routineId: 3 } });
    expect(client.getQueryState(queryKeys.routines(99)).isInvalidated).toBe(false);

    logLiveSet.mockRejectedValue(Object.assign(new Error('nope'), { status: 400 }));
    await dispatch({ routineRun: { key: 'r1', routineId: 3, groupKey: 'g1' } }).catch(() => {});
    expect(client.getQueryState(queryKeys.routines(99)).isInvalidated).toBe(false);
  });

  it('promotes the real session from the response, so contextSessionId needs no round trip', async () => {
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.liveSession(PERSON))).toEqual(SESSION);
  });

  it('seeds the confirmed row, carrying tempId so the row keeps one React key', async () => {
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.sessionSets(55, EXERCISE))).toEqual([
      { ...SET, tempId: 'optimistic-abc' },
    ]);
  });

  // Sets 2+ (and session-edit mode) DO get an optimistic row from onMutate, keyed on the tempId.
  // Appending the confirmed row instead of replacing it would paint the same set twice.
  it('REPLACES an optimistic row in place rather than duplicating it', async () => {
    client.setQueryData(queryKeys.sessionSets(55, EXERCISE), [
      { id: 1, weight: 95, reps: 5 },
      { id: 'optimistic-abc', weight: 100, reps: 5, optimistic: true },
    ]);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    const rows = client.getQueryData(queryKeys.sessionSets(55, EXERCISE));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({ ...SET, tempId: 'optimistic-abc' });
  });

  // Deleted while this create was still on the wire: its DELETE_SET is queued right behind
  // (offlineSetEdits.js's deleteQueuedSet), and seeding the confirmed row would put the set back on
  // screen until that delete lands.
  it('does not seed a row for a set deleted while its create was in flight', async () => {
    let land;
    logLiveSet.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    deleteSet.mockResolvedValue(null);
    const created = dispatch();
    await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalled());
    new MutationObserver(client, { ...client.getMutationDefaults(DELETE_SET_MUTATION_KEY), mutationKey: DELETE_SET_MUTATION_KEY })
      .mutate({ setId: 'optimistic-abc', personId: PERSON, exerciseId: EXERCISE, sessionId: null })
      .catch(() => {});

    land({ isPR: false, best: null, session: SESSION, set: SET });
    await created;

    expect(client.getQueryData(queryKeys.sessionSets(55, EXERCISE)) ?? []).toEqual([]);
    await vi.waitFor(() => expect(deleteSet).toHaveBeenCalledWith(SET.id));
  });

  // The first set of a workout, deleted while its create was in flight: the delete was dispatched
  // with sessionId null (none existed yet), but the row that matters lives under the session the
  // create landed in. Reconciling the null key alone left a row fetched between the two writes on
  // screen.
  it('reconciles a tempId delete against the session its create landed in', async () => {
    let land;
    let finishDelete;
    logLiveSet.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    deleteSet.mockReturnValue(new Promise((resolve) => { finishDelete = resolve; }));
    const created = dispatch();
    await vi.waitFor(() => expect(logLiveSet).toHaveBeenCalled());
    new MutationObserver(client, { ...client.getMutationDefaults(DELETE_SET_MUTATION_KEY), mutationKey: DELETE_SET_MUTATION_KEY })
      .mutate({ setId: 'optimistic-abc', personId: PERSON, exerciseId: EXERCISE, sessionId: null })
      .catch(() => {});
    land({ isPR: false, best: null, session: SESSION, set: SET });
    await created;
    await vi.waitFor(() => expect(deleteSet).toHaveBeenCalledWith(SET.id));
    // What the create's own refetch could have brought back before the delete landed.
    client.setQueryData(queryKeys.sessionSets(55, EXERCISE), [SET]);

    finishDelete(null);

    await vi.waitFor(() => expect(client.getQueryState(queryKeys.sessionSets(55, EXERCISE)).isInvalidated).toBe(true));
  });

  it('is a no-op when the server row is already present (a replay)', async () => {
    client.setQueryData(queryKeys.sessionSets(55, EXERCISE), [SET]);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.sessionSets(55, EXERCISE))).toEqual([SET]);
  });

  // The same null -> real key flip cold-keyed the summary, dropping the cards to skeletons and
  // blinking the weight/reps steppers through an em dash (prefill derives from summary.lastSession).
  it('carries the summary across the null -> real session key', async () => {
    const summary = { lastSession: { sets: [{ weight: 95, reps: 5 }] }, best: { est1rm: 110 } };
    client.setQueryData(queryKeys.exerciseSummary(PERSON, EXERCISE, null), summary);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.exerciseSummary(PERSON, EXERCISE, 55))).toEqual(summary);
  });

  it('never overwrites a summary already fetched under the real key', async () => {
    client.setQueryData(queryKeys.exerciseSummary(PERSON, EXERCISE, null), { lastSession: 'STALE', best: null });
    client.setQueryData(queryKeys.exerciseSummary(PERSON, EXERCISE, 55), { lastSession: 'REAL', best: null });
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.exerciseSummary(PERSON, EXERCISE, 55))).toEqual({ lastSession: 'REAL', best: null });
  });

  // mode 'session' is "editing a specific PAST session" -- its response carries that session, which
  // is emphatically not this person's live session.
  it('does NOT promote a session in mode "session" (editing a past workout)', async () => {
    logSetIntoSession.mockResolvedValue({ isPR: false, best: null, session: { id: 999, startedAt: 'x' }, set: { ...SET, sessionId: 999 } });

    await dispatch({ mode: 'session', sessionId: 999 });

    expect(client.getQueryData(queryKeys.liveSession(PERSON))).toBeUndefined();
  });

  // A queued set replaying after End Workout must not resurrect the finished session into the cache.
  it('does NOT promote a session this device has already ended', async () => {
    markSessionEnded(PERSON, 55);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.liveSession(PERSON))).toBeUndefined();
  });

  // Ended while this create was still pending -- no session id existed to mark at the tap, so the
  // End recorded the create instead. When it lands, its session is the ENDED workout: marked, and
  // never written back as live. docs/incidents/2026-09-23-end-workout-mid-save-resurrected.md
  it('marks the session a create of an ended workout lands in as ended, and does not promote it', async () => {
    markCreatesEnded(PERSON, ['optimistic-abc']);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.liveSession(PERSON))).toBeUndefined();
    expect(isSessionEnded(PERSON, SESSION.id)).toBe(true);
  });

  // That session never becomes live on this device, and the Log tab only fetches history while one
  // is -- so an invalidation alone reached nothing that acted on it, and history never learned the
  // ended workout existed (the next workout's first set then celebrated as the first ever). The
  // landing FETCHES it, with no observer mounted at all.
  it('fetches history when a create of an ended workout lands, with nothing observing it', async () => {
    markCreatesEnded(PERSON, ['optimistic-abc']);
    // The app's clients treat history as fresh for a minute (the default below is 0), and it was
    // fetched moments before this set landed -- so a fetch that honoured that would skip it.
    client.setQueryDefaults(queryKeys.history(PERSON), { staleTime: 60 * 1000 });
    client.setQueryData(queryKeys.history(PERSON), []);
    getHistory.mockResolvedValue([{ id: SESSION.id, entries: [{ exerciseId: EXERCISE, sets: [SET] }] }]);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    // Scoped to the workout the set landed in, with the start time the response gave.
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledWith(PERSON, {
      readCached: expect.any(Function),
      scope: { sessions: [SESSION.id], at: [SESSION.startedAt] },
      full: false,
    }));
    await vi.waitFor(() => expect(client.getQueryData(queryKeys.history(PERSON))).toHaveLength(1));
  });

  // The exercise's page between workouts reads the summary under no session, which may have been fetched
  // just before this set landed.
  it('refreshes the summary with no session when a create of an ended workout lands', async () => {
    const key = queryKeys.exerciseSummary(PERSON, EXERCISE, null);
    client.setQueryData(key, { lastSession: null });
    markCreatesEnded(PERSON, ['optimistic-abc']);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryState(key).isInvalidated).toBe(true);
  });

  // The other half: a set logged AFTER that End starts the next workout, which must go live.
  it('still promotes the session of a create logged after the End', async () => {
    markCreatesEnded(PERSON, ['optimistic-earlier']);
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });

    await dispatch();

    expect(client.getQueryData(queryKeys.liveSession(PERSON))).toEqual(SESSION);
    expect(isSessionEnded(PERSON, SESSION.id)).toBe(false);
  });

  // A past-session edit logs into a session that is not the live one; the marker is about live
  // workouts only, so it must not touch the session being edited.
  it('leaves a session-edit create alone even if its tempId was recorded', async () => {
    markCreatesEnded(PERSON, ['optimistic-abc']);
    logSetIntoSession.mockResolvedValue({ isPR: false, best: null, session: { id: 999, startedAt: 'x' }, set: { ...SET, sessionId: 999 } });

    await dispatch({ mode: 'session', sessionId: 999 });

    expect(isSessionEnded(PERSON, 999)).toBe(false);
  });

  // ---- Degraded conditions: the whole block must be inert ------------------------------------
  // `data` is non-undefined only when the server returned a success body, so none of the writes
  // above can fire while offline (the mutation pauses and never settles), during lie-fi or on a
  // definitive 4xx (settles with data === undefined), or against a 5xx / cold start.
  // pendingBeforeSession stays the sole source of those rows, exactly as before this change.
  describe('is inert unless the server actually answered', () => {
    function expectNothingWritten() {
      expect(client.getQueryData(queryKeys.liveSession(PERSON))).toBeUndefined();
      expect(client.getQueryData(queryKeys.sessionSets(55, EXERCISE))).toBeUndefined();
      expect(client.getQueryData(queryKeys.sessionSets(null, EXERCISE))).toBeUndefined();
      expect(client.getQueryData(queryKeys.exerciseSummary(PERSON, EXERCISE, 55))).toBeUndefined();
    }

    it('writes nothing on a statusless network rejection (lie-fi, retries exhausted)', async () => {
      logLiveSet.mockRejectedValue(new TypeError('Failed to fetch'));
      await dispatch().catch(() => {});
      expectNothingWritten();
    });

    it('writes nothing on a 503 (DB down / backend cold start)', async () => {
      logLiveSet.mockRejectedValue({ status: 503 });
      await dispatch().catch(() => {});
      expectNothingWritten();
    });

    it('writes nothing on a definitive 4xx', async () => {
      logLiveSet.mockRejectedValue({ status: 400 });
      await dispatch().catch(() => {});
      expectNothingWritten();
    });

    it('writes nothing while paused offline -- the mutation never settles at all', async () => {
      const wasOnline = onlineManager.isOnline();
      onlineManager.setOnline(false);
      try {
        logLiveSet.mockResolvedValue({ isPR: false, best: null, session: SESSION, set: SET });
        dispatch().catch(() => {});
        await Promise.resolve();
        expect(logLiveSet).not.toHaveBeenCalled();
        expectNothingWritten();
      } finally {
        onlineManager.setOnline(wasOnline);
      }
    });

    // A response missing either half must not half-apply the reconciliation.
    it('writes nothing when the response carries no session (defensive)', async () => {
      logLiveSet.mockResolvedValue({ isPR: false, best: null, session: null, set: SET });
      await dispatch().catch(() => {});
      expect(client.getQueryData(queryKeys.liveSession(PERSON))).toBeUndefined();
      expect(client.getQueryData(queryKeys.sessionSets(null, EXERCISE))).toBeUndefined();
    });
  });
});


// The optimistic exercise must be replaced by the server's row IN THE CACHE, not merely invalidated.
//
// LogTab migrates its selection from the temp id to the real one the instant this mutation reports
// success. An invalidation only marks the two keys stale -- the real row does not land until its
// refetch completes a round trip later -- so without the in-place swap there is a window where
// neither id is in either list, `selectedExercise` resolves to null, and ExerciseDetail unmounts
// back to the picker. That window swallowed the first tap on a just-created timed exercise's Time
// field (caught by endurance.spec.ts, which passed on main and failed on the branch).
describe('createExercise onSettled reconciles from the response, not just by invalidating', () => {
  let client;

  beforeEach(async () => {
    vi.clearAllMocks();
    await clearExerciseIdMap();
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    registerOfflineMutationDefaults(client, { retry: false });
    favoriteExercise.mockResolvedValue({});
  });
  afterEach(async () => {
    await clearExerciseIdMap();
  });

  function dispatch(variables) {
    const observer = new MutationObserver(client, {
      ...client.getMutationDefaults(CREATE_EXERCISE_MUTATION_KEY),
      mutationKey: CREATE_EXERCISE_MUTATION_KEY,
    });
    return observer.mutate(variables);
  }

  function seedOptimistic(tempId, personId) {
    const row = { id: tempId, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false, isFavorite: true, tags: [], optimistic: true };
    client.setQueryData(queryKeys.exercises(), [row]);
    client.setQueryData(queryKeys.personExercises(personId), [row]);
  }

  it('replaces the temp row with the server row in both lists, in place', async () => {
    const tempId = newTempExerciseId();
    seedOptimistic(tempId, 7);
    addExercise.mockResolvedValue({ id: 4242, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false });

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k1' });

    for (const key of [queryKeys.exercises(), queryKeys.personExercises(7)]) {
      const rows = client.getQueryData(key);
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(4242);
      // The measure must survive the swap -- ExerciseDetail reads it to decide Reps vs Time.
      expect(rows[0].trackingType).toBe('duration');
    }
  });

  it('keeps the per-person overlay the optimistic row carried', async () => {
    // ExerciseDto has no isFavorite/tags, so a blind overwrite would drop the exercise out of the
    // person's picker until the refetch landed -- the same one-round-trip hole, in a different shape.
    const tempId = newTempExerciseId();
    seedOptimistic(tempId, 7);
    addExercise.mockResolvedValue({ id: 4242, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false });

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k2' });

    // Looked up BY THE REAL ID on purpose: reading [0].isFavorite would still find the untouched
    // optimistic row and pass with the swap deleted.
    const confirmed = client.getQueryData(queryKeys.personExercises(7)).find((e) => e.id === 4242);
    expect(confirmed).toBeDefined();
    expect(confirmed.isFavorite).toBe(true);
    expect(confirmed.tags).toEqual([]);
  });

  it('adds the server row when the temp row has already gone (a refetch beat it)', async () => {
    // The invalidations from a PREVIOUS create can land mid-flight and replace the array, taking the
    // temp row with them. The confirmed exercise still has to end up in the list.
    const tempId = newTempExerciseId();
    client.setQueryData(queryKeys.exercises(), []);
    client.setQueryData(queryKeys.personExercises(7), []);
    addExercise.mockResolvedValue({ id: 4242, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false });

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k3' });

    expect(client.getQueryData(queryKeys.exercises()).map((e) => e.id)).toEqual([4242]);
    expect(client.getQueryData(queryKeys.personExercises(7)).map((e) => e.id)).toEqual([4242]);
  });

  it('does not duplicate when the server row is already present', async () => {
    // A replayed create returns the already-committed exercise, which a refetch may have brought in
    // first. Appending beside it would put the same exercise in the picker twice.
    const tempId = newTempExerciseId();
    const real = { id: 4242, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false };
    client.setQueryData(queryKeys.exercises(), [real]);
    client.setQueryData(queryKeys.personExercises(7), [real]);
    addExercise.mockResolvedValue(real);

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k3b' });

    expect(client.getQueryData(queryKeys.exercises())).toHaveLength(1);
    expect(client.getQueryData(queryKeys.personExercises(7))).toHaveLength(1);
  });

  it('never BUILDS either list -- a replay after a cache clear must not invent a catalog', async () => {
    // A create replayed from the outbox has no component behind it, and the query cache it was
    // queued against may be gone: cleared on an auth change, or dropped by the 24h maxAge / buster
    // bump the outbox deliberately does not share. Building the entry here would leave a catalog
    // holding exactly this one exercise, stamped as freshly fetched -- and with no observer to
    // refetch it, or offline before the invalidation lands, that is the person's whole library.
    const tempId = newTempExerciseId();
    addExercise.mockResolvedValue({ id: 4242, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false });

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k7' });

    expect(client.getQueryData(queryKeys.exercises())).toBeUndefined();
    expect(client.getQueryData(queryKeys.personExercises(7))).toBeUndefined();
  });

  it('clears the optimistic marker off the confirmed row', async () => {
    const tempId = newTempExerciseId();
    seedOptimistic(tempId, 7);
    addExercise.mockResolvedValue({ id: 4242, name: 'Ring Support Hold', trackingType: 'duration', isGlobal: false });

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k8' });

    expect(client.getQueryData(queryKeys.exercises())[0]).not.toHaveProperty('optimistic');
  });

  it('is inert when the write never reached the server', async () => {
    // Same argument as LOG_SET's reconciliation: it sits behind `created?.id`, so it cannot run
    // while paused offline (never settles), on a definitive 4xx, or against a 5xx. No connectivity
    // branch, and nothing for resilience.md's register.
    const tempId = newTempExerciseId();
    seedOptimistic(tempId, 7);
    addExercise.mockRejectedValueOnce({ status: 400 });

    await dispatch({ tempId, name: 'Ring Support Hold', trackingType: 'duration', personId: 7, idempotencyKey: 'k4' }).catch(() => {});

    // The optimistic row is left exactly as it was -- it is still the only thing the screen has.
    expect(client.getQueryData(queryKeys.exercises())[0].id).toBe(tempId);
    expect(client.getQueryData(queryKeys.personExercises(7))[0].id).toBe(tempId);
  });
});

// refreshHistory -- how every write refreshes History. Found by the parity convergence check: after
// an End landed while a History fetch from BEFORE it was still in flight, and nothing was observing
// History (the Log tab's observer is disabled once no workout is live), TanStack let the old fetch
// finish, stored its answer as fresh and cleared the invalidation -- so History showed the ended
// workout as in progress for the whole staleTime.
// The synced History shape through the app's REAL persistence path -- the persister serializes to a
// JSON string -- so a reload restores months WITH their fingerprints, and the next sync can offer
// them instead of downloading everything again.
describe('synced History across a persist/restore round trip', () => {
  it('restores every month with its fingerprint, readable and offerable to the next sync', () => {
    const client = new QueryClient();
    const key = queryKeys.history(7);
    const synced = {
      format: HISTORY_FORMAT,
      months: {
        '2026-06': { fp: 'a', sessions: [{ id: 2, startedAt: '2026-06-02T10:00:00Z', entries: [] }] },
        '2026-05': { fp: 'b', sessions: [{ id: 1, startedAt: '2026-05-02T10:00:00Z', entries: [] }] },
      },
      fullSyncedAt: Date.now(),
    };
    client.setQueryData(key, synced);

    const persisted = JSON.parse(JSON.stringify(dehydrate(client, persistOptions.dehydrateOptions)));
    const afterReload = new QueryClient();
    hydrate(afterReload, persisted);

    const restored = afterReload.getQueryData(key);
    expect(flattenHistory(restored).map((s) => s.id)).toEqual([2, 1]);
    expect(fingerprintsOf(heldForSync(restored))).toEqual({ '2026-06': 'a', '2026-05': 'b' });
    client.clear();
    afterReload.clear();
  });
});

// The scope of a write's History refresh: the workout it touched, with every start time this device
// knows for it. The server adds where the workout is NOW, so these are the months the device HOLDS it
// in -- which is what lets a workout moved elsewhere be reloaded in both places.
describe('historyScopeFor', () => {
  const PERSON_ID = 7;
  let scopeClient;

  beforeEach(() => {
    scopeClient = new QueryClient();
  });

  it('is null -- the ordinary sync -- for a workout it cannot name', () => {
    expect(historyScopeFor(scopeClient, PERSON_ID, null)).toBeNull();
    expect(historyScopeFor(scopeClient, PERSON_ID, undefined)).toBeNull();
    expect(historyScopeFor(scopeClient, PERSON_ID, 'optimistic-123')).toBeNull();
  });

  it('carries the start time the write gave, and the one History holds when it differs', () => {
    scopeClient.setQueryData(queryKeys.history(PERSON_ID), {
      format: HISTORY_FORMAT,
      fullSyncedAt: Date.now(),
      months: { '2026-05': { fp: 'b', sessions: [{ id: 9, startedAt: '2026-05-10T10:00:00Z', entries: [] }] } },
    });

    // Moved to March elsewhere; the write's response knows the new time, the cache the old one.
    expect(historyScopeFor(scopeClient, PERSON_ID, 9, '2026-03-20T10:00:00Z')).toEqual({
      sessions: [9],
      at: ['2026-03-20T10:00:00Z', '2026-05-10T10:00:00Z'],
    });
  });

  it('finds the live workout, which History may not hold yet', () => {
    scopeClient.setQueryData(queryKeys.liveSession(PERSON_ID), { id: 12, startedAt: '2026-06-15T09:00:00Z' });

    expect(historyScopeFor(scopeClient, PERSON_ID, 12)).toEqual({ sessions: [12], at: ['2026-06-15T09:00:00Z'] });
  });

  it('still scopes a workout it has no time for -- the server finds where it is now', () => {
    expect(historyScopeFor(scopeClient, PERSON_ID, 12)).toEqual({ sessions: [12], at: [] });
  });

  it('does not repeat a time it knows twice', () => {
    scopeClient.setQueryData(queryKeys.liveSession(PERSON_ID), { id: 12, startedAt: '2026-06-15T09:00:00Z' });

    expect(historyScopeFor(scopeClient, PERSON_ID, 12, '2026-06-15T09:00:00Z').at).toEqual(['2026-06-15T09:00:00Z']);
  });
});

describe('refreshHistory', () => {
  let client;
  const PERSON = 7;
  const key = queryKeys.history(PERSON);

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60 * 1000 } } });
    getHistory.mockReset();
  });

  afterEach(() => client.clear());

  it('fetches History with nothing observing it', async () => {
    client.setQueryData(key, ['before']);
    getHistory.mockResolvedValue(['after']);

    refreshHistory(client, PERSON);

    await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
    // No scope given: the ordinary all-months sync.
    expect(getHistory).toHaveBeenCalledWith(PERSON, { readCached: expect.any(Function), scope: null, full: false });
  });

  it('replaces a fetch still in flight from before the write, even when that fetch finishes last', async () => {
    client.setQueryData(key, ['before']);
    let finishStale;
    getHistory.mockImplementationOnce(() => new Promise((resolve) => { finishStale = () => resolve(['stale']); }));
    getHistory.mockResolvedValueOnce(['after']);

    // A fetch that began before the write reached the server -- the ended-workout prefetch, a warm.
    const inFlight = client.prefetchQuery({ queryKey: key, queryFn: () => getHistory(PERSON, {}), staleTime: 0 });
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));

    refreshHistory(client, PERSON);
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(2));
    finishStale();
    await inFlight;

    await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
    // Not a transient pass: nothing later puts the old answer back as fresh.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.getQueryData(key)).toEqual(['after']);
  });

  it('leaves History marked stale when the fetch cannot complete, so the next reader refetches', async () => {
    client.setQueryData(key, ['before']);
    getHistory.mockRejectedValue(new Error('offline'));

    refreshHistory(client, PERSON);

    await vi.waitFor(() => expect(getHistory).toHaveBeenCalled());
    await vi.waitFor(() => expect(client.getQueryState(key).fetchStatus).toBe('idle'));
    expect(client.getQueryData(key)).toEqual(['before']);
    expect(client.getQueryState(key).isInvalidated).toBe(true);
  });

  // The fetch a refresh cancels was asking about ITS write's months. A later write's refresh must ask
  // about them too, or an edit to an August workout followed a moment later by a set in September's
  // left August showing the old set, marked fresh, until the next ordinary sync.
  describe('the scope a cancelled refresh was owed', () => {
    const AUGUST = { sessions: [1], at: ['2026-08-10T10:00:00Z'] };
    const SEPTEMBER = { sessions: [2], at: ['2026-09-20T10:00:00Z'] };
    const scopes = () => getHistory.mock.calls.map(([, options]) => options.scope);

    it('is carried by the refresh that cancelled it', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementationOnce(() => new Promise(() => {})); // still in flight when cancelled
      getHistory.mockResolvedValueOnce(['after']);

      refreshHistory(client, PERSON, AUGUST);
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, SEPTEMBER);

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(scopes()[1]).toEqual({ sessions: [1, 2], at: ['2026-08-10T10:00:00Z', '2026-09-20T10:00:00Z'] });
    });

    it('survives a refresh that failed, until one succeeds', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockRejectedValueOnce(new Error('offline'));
      getHistory.mockResolvedValue(['after']);

      refreshHistory(client, PERSON, AUGUST);
      await vi.waitFor(() => expect(client.getQueryState(key).status).toBe('error'));
      refreshHistory(client, PERSON, SEPTEMBER);
      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      refreshHistory(client, PERSON, SEPTEMBER);
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(3));

      expect(scopes()[1].sessions).toEqual([1, 2]);
      // Paid by the second refresh's success: the third owes only its own.
      expect(scopes()[2]).toEqual(SEPTEMBER);
    });

    it('is carried by a request two refreshes in one tick share', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockResolvedValue(['after']);

      refreshHistory(client, PERSON, AUGUST);
      refreshHistory(client, PERSON, SEPTEMBER);

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(getHistory).toHaveBeenCalledTimes(1);
      expect(scopes()[0].sessions).toEqual([1, 2]);
    });

    it('is an ordinary sync when an ordinary one was owed', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementationOnce(() => new Promise(() => {}));
      getHistory.mockResolvedValueOnce(['after']);

      refreshHistory(client, PERSON); // the End of a workout
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, SEPTEMBER);

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(scopes()[1]).toBeNull();
    });

    it('is an ordinary sync once the union passes what the server accepts', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementation(() => new Promise(() => {}));

      for (let id = 1; id <= 9; id += 1) {
        refreshHistory(client, PERSON, { sessions: [id], at: [] });
        await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(id));
      }

      expect(scopes()[7].sessions).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(scopes()[8]).toBeNull();
    });
  });

  // An ORDINARY sync begun elsewhere -- the boot warm on app open, a refocus, the periodic warm --
  // is re-verifying every month, including ones another device changed. A write's refresh that
  // cancels it must not narrow it to the write's month: on lower, an app opened with a set queued
  // offline cancelled its own boot sync this way and threw away another device's change to August,
  // whose answer had already arrived, until the next ordinary sync.
  describe('an ordinary sync a refresh cancels', () => {
    const SEPTEMBER = { sessions: [2], at: ['2026-09-20T10:00:00Z'] };
    const scopes = () => getHistory.mock.calls.map(([, options]) => options?.scope ?? null);

    it('makes the refresh that cancelled it ordinary', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementationOnce(() => new Promise(() => {})); // the boot warm, in flight
      getHistory.mockResolvedValueOnce(['after']);

      client.prefetchQuery({ queryKey: key, queryFn: () => getHistory(PERSON, {}), staleTime: 0 });
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, SEPTEMBER);

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(scopes()[1]).toBeNull();
    });

    it('does not make a refresh ordinary when the fetch it cancels is a refresh of its own', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementationOnce(() => new Promise(() => {}));
      getHistory.mockResolvedValueOnce(['after']);

      refreshHistory(client, PERSON, SEPTEMBER);
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, SEPTEMBER);

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(scopes()[1]).toEqual(SEPTEMBER);
    });

    it('makes the refresh ordinary when the sync it cancels is paused offline', async () => {
      client.setQueryData(key, ['before']);
      onlineManager.setOnline(false);
      try {
        client.prefetchQuery({ queryKey: key, queryFn: () => getHistory(PERSON, {}), staleTime: 0 });
        await vi.waitFor(() => expect(client.getQueryState(key).fetchStatus).toBe('paused'));
        getHistory.mockResolvedValue(['after']);
        refreshHistory(client, PERSON, SEPTEMBER);
      } finally {
        onlineManager.setOnline(true);
      }

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(scopes().at(-1)).toBeNull();
    });
  });

  // The re-download the person asked for (a reload of History, a pull down on it): lib/historyReload.js.
  describe('a full re-download', () => {
    const SEPTEMBER = { sessions: [2], at: ['2026-09-20T10:00:00Z'] };
    const fulls = () => getHistory.mock.calls.map(([, options]) => options.full);

    it('asks for every month, with no scope', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockResolvedValue(['after']);

      refreshHistory(client, PERSON, SEPTEMBER, { full: true });

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(getHistory).toHaveBeenCalledWith(PERSON, { readCached: expect.any(Function), scope: null, full: true });
    });

    // A set logged while the re-download is still coming must not quietly turn it back into a sync
    // that trusts what the device holds -- the person asked not to.
    it('is carried by a write refresh that cancels it, and paid only by a request that carried it', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementationOnce(() => new Promise(() => {}));
      getHistory.mockResolvedValueOnce(['after']);
      getHistory.mockResolvedValueOnce(['later']);

      refreshHistory(client, PERSON, null, { full: true });
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, SEPTEMBER);
      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      refreshHistory(client, PERSON, SEPTEMBER);
      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['later']));

      expect(fulls()).toEqual([true, true, false]);
      expect(getHistory.mock.calls[1][1].scope).toBeNull();
      expect(getHistory.mock.calls[2][1].scope).toEqual(SEPTEMBER);
    });

    // Pulling twice, or a reload's re-download still running when the person pulls: the server
    // finishes an abandoned request anyway, so a second would only pay for the same thing twice.
    it('is not restarted by asking again while one is in flight', async () => {
      client.setQueryData(key, ['before']);
      let finish;
      getHistory.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(['after']); }));

      refreshHistory(client, PERSON, null, { full: true });
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, null, { full: true });
      finish();

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(getHistory).toHaveBeenCalledTimes(1);
    });

    // An ordinary sync in flight (the boot warm on the reload that asked for this) is replaced, not
    // joined: joining it would answer "re-download everything" with a sync that trusts the device.
    it('replaces an ordinary sync in flight', async () => {
      client.setQueryData(key, ['before']);
      getHistory.mockImplementationOnce(() => new Promise(() => {}));
      getHistory.mockResolvedValueOnce(['after']);

      client.prefetchQuery({ queryKey: key, queryFn: () => getHistory(PERSON, {}), staleTime: 0 });
      await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
      refreshHistory(client, PERSON, null, { full: true });

      await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['after']));
      expect(fulls()).toEqual([undefined, true]);
    });
  });

  it('refreshes every person whose History this device holds', async () => {
    client.setQueryData(queryKeys.history(1), ['a']);
    client.setQueryData(queryKeys.history(2), ['b']);
    getHistory.mockImplementation((personId) => Promise.resolve([`fresh-${personId}`]));

    refreshHistoryForEveryone(client);

    await vi.waitFor(() => expect(client.getQueryData(queryKeys.history(1))).toEqual(['fresh-1']));
    await vi.waitFor(() => expect(client.getQueryData(queryKeys.history(2))).toEqual(['fresh-2']));
  });
});
