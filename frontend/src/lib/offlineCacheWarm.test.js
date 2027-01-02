import { MutationObserver, QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmOfflineCache, peopleToWarm, MAX_WARMED_PEOPLE } from './offlineCacheWarm';
import { queryKeys } from '../api/queryKeys';
import { LOG_SET_MUTATION_KEY, refreshHistory } from './queryClient';

vi.mock('../api/exercises', () => ({
  listExercises: vi.fn().mockResolvedValue([{ id: 1, name: 'Squat' }]),
  listPersonExercises: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/roster', () => ({ listRoster: vi.fn().mockResolvedValue([]) }));
vi.mock('../api/tags', () => ({
  listTags: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/routines', () => ({
  listRoutines: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/sessions', () => ({
  getLiveSession: vi.fn().mockResolvedValue(null),
  getHistory: vi.fn().mockResolvedValue([]),
  getHistoryWindow: vi.fn().mockResolvedValue({ windowStart: null, hiddenSessions: 0, earliestHiddenAt: null }),
}));
// Kept as a tripwire: the PRs board is derived from History on the device now
// (hooks/useStatsFromHistory.js), and the warm must never go back to asking for /prs.
vi.mock('../api/stats', () => ({
  getPrs: vi.fn().mockResolvedValue([]),
}));

import { listExercises, listPersonExercises } from '../api/exercises';
import { listRoster } from '../api/roster';
import { listTags } from '../api/tags';
import { listRoutines } from '../api/routines';
import { getLiveSession, getHistory, getHistoryWindow } from '../api/sessions';
import { getPrs } from '../api/stats';

const PEOPLE = [{ id: 1 }, { id: 2 }];

describe('warmOfflineCache', () => {
  let client;

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    client = new QueryClient();
  });

  afterEach(() => {
    client.clear();
    onlineManager.setOnline(true);
  });

  // 2.7's end user test, ACC-F3: a client's phone asked at every start, and was refused.
  it('asks for the trainer’s client list, and not on a client’s own login', async () => {
    await warmOfflineCache(client, PEOPLE, { isMember: true });
    expect(listRoster).not.toHaveBeenCalled();
    await warmOfflineCache(client, PEOPLE);
    expect(listRoster).toHaveBeenCalledTimes(1);
  });

  it('warms the shared catalog/tags once and each person\'s logging-essentials keys', async () => {
    await warmOfflineCache(client, PEOPLE);

    expect(listExercises).toHaveBeenCalledTimes(1);
    expect(listTags).toHaveBeenCalledTimes(1);
    expect(listPersonExercises).toHaveBeenCalledTimes(2);
    expect(listRoutines).toHaveBeenCalledTimes(2);
    expect(getLiveSession).toHaveBeenCalledTimes(2);
    expect(getHistory).toHaveBeenCalledTimes(2);
    // PRs and Trends are warmed BY warming History: both are derived from it on the device. /prs
    // loaded every set the person had ever logged, on every boot, refocus and five-minute tick.
    expect(getPrs).not.toHaveBeenCalled();
    expect(getHistoryWindow).toHaveBeenCalledTimes(2);

    for (const person of PEOPLE) {
      expect(listPersonExercises).toHaveBeenCalledWith(person.id);
      expect(listRoutines).toHaveBeenCalledWith(person.id);
      expect(getLiveSession).toHaveBeenCalledWith(person.id);
      // An ORDINARY sync, through refreshHistory: scope null re-verifies every month.
      expect(getHistory).toHaveBeenCalledWith(person.id, { readCached: expect.any(Function), scope: null, full: false });
      expect(client.getQueryData(queryKeys.history(person.id))).toEqual([]);
      // Without this key warmed, the three clamped tabs go back to looking COMPLETE while offline
      // -- the same screen saying two different things depending on the network, which is the one
      // thing resilience.md forbids outright. It is one small row per person.
      expect(getHistoryWindow).toHaveBeenCalledWith(person.id);
      expect(client.getQueryData(queryKeys.historyWindow(person.id))).toEqual({
        windowStart: null,
        hiddenSessions: 0,
        earliestHiddenAt: null,
      });
    }
    expect(client.getQueryData(queryKeys.exercises())).toEqual([{ id: 1, name: 'Squat' }]);
  });

  // Shared turned off: the person is gone from the list, and their data stayed in this phone's saved copy.
  it('forgets what it kept of people this login no longer sees', async () => {
    const theirs = [queryKeys.history(3), queryKeys.routines(3), queryKeys.liveSession(3), queryKeys.sessionSets(55, 1), queryKeys.exerciseSummary(3, 1, null)];
    theirs.forEach((key) => client.setQueryData(key, []));
    client.setQueryData(queryKeys.liveSession(3), { id: 55 });
    client.setQueryData(queryKeys.sessionSets(56, 1), []);
    client.setQueryData(queryKeys.customFields(2, 1), []);

    await warmOfflineCache(client, PEOPLE);

    theirs.forEach((key) => expect(client.getQueryState(key), key.join()).toBeUndefined());
    expect(client.getQueryState(queryKeys.sessionSets(56, 1))).toBeDefined();
    expect(client.getQueryState(queryKeys.customFields(2, 1))).toBeDefined();
    expect(client.getQueryState(queryKeys.history(1))).toBeDefined();
  });

  it('does NOT warm session-scoped exercise-detail keys', async () => {
    await warmOfflineCache(client, PEOPLE);

    // exerciseSummary is deliberately still not prefetched here -- ExerciseDetail derives it
    // client-side from the (now-warmed) history cache instead. See exerciseSummaryFromHistory.js.
    expect(client.getQueryData(queryKeys.exerciseSummary(1, 5, null))).toBeUndefined();
    expect(client.getQueryData(queryKeys.sessionSets(null, 5))).toBeUndefined();
  });

  it('is a no-op while offline', async () => {
    onlineManager.setOnline(false);

    await warmOfflineCache(client, PEOPLE);

    expect(listExercises).not.toHaveBeenCalled();
    expect(getHistory).not.toHaveBeenCalled();
    expect(getPrs).not.toHaveBeenCalled();
  });

  it('is a no-op with an empty or missing people list', async () => {
    await warmOfflineCache(client, []);
    await warmOfflineCache(client, null);

    expect(getLiveSession).not.toHaveBeenCalled();
    // Shared catalog/tags targets are only built once people.flatMap runs, but the whole call
    // short-circuits before building targets at all when there's no one to warm for.
    expect(listExercises).not.toHaveBeenCalled();
  });

  it('does not let one failed warm abort the rest (Promise.allSettled fan-out)', async () => {
    getHistory.mockRejectedValueOnce(new Error('network blip'));

    await expect(warmOfflineCache(client, PEOPLE)).resolves.toBeUndefined();

    expect(listExercises).toHaveBeenCalledTimes(1);
    expect(getLiveSession).toHaveBeenCalledTimes(2);
  });
});

// Issue #146. A restored entry's dataUpdatedAt describes the previous page session, so "fresh"
// is not the same as "correct" -- anything the throttled (1s) persister missed is silently
// preserved as stale. The boot warm is the one chance to repair that before the 5-minute tick.
describe('warmOfflineCache afterRestore', () => {
  let client;

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    client = new QueryClient();
  });
  afterEach(() => {
    client.clear();
    onlineManager.setOnline(true);
  });

  // A just-created offline exercise carrying every personalization that rides on this same key --
  // favorite, tags and the persistent note all live on PersonExerciseDto, and the favorite flag in
  // particular is written optimistically (ExerciseDetail#handleToggleFavorite) so the star responds
  // instantly offline. All of it is local-only until the outbox drains.
  const UNSYNCED_EXERCISE = {
    id: 99,
    name: 'Temp Squat',
    isFavorite: true,
    tags: [{ id: 1, name: 'Legs' }],
    note: 'belt on the top set',
  };

  // Seeds every warmed key as if it had just been restored from disk: present, and new enough
  // that the ordinary 30s warm staleness check would skip it.
  function seedRestoredCache() {
    for (const person of PEOPLE) {
      client.setQueryData(queryKeys.routines(person.id), []);
      client.setQueryData(queryKeys.history(person.id), []);
      client.setQueryData(queryKeys.personExercises(person.id), [UNSYNCED_EXERCISE]);
      client.setQueryData(queryKeys.liveSession(person.id), null);
      client.setQueryData(queryKeys.historyWindow(person.id), {
        windowStart: null,
        hiddenSessions: 0,
        earliestHiddenAt: null,
      });
    }
    client.setQueryData(queryKeys.exercises(), [UNSYNCED_EXERCISE]);
  }

  it('an ordinary warm skips a just-restored cache entirely -- this is the bug', async () => {
    seedRestoredCache();

    await warmOfflineCache(client, PEOPLE);

    // Everything looks fresh, so nothing is refetched and a routine created just before the
    // reload stays invisible.
    expect(listRoutines).not.toHaveBeenCalled();
    expect(getHistory).not.toHaveBeenCalled();
    expect(getHistoryWindow).not.toHaveBeenCalled();
  });

  it('the boot warm refetches the server-owned collections even though they look fresh', async () => {
    seedRestoredCache();
    listRoutines.mockResolvedValue([{ id: 7, name: 'Push Day' }]);

    await warmOfflineCache(client, PEOPLE, { afterRestore: true });

    expect(listRoutines).toHaveBeenCalledTimes(2);
    expect(getHistory).toHaveBeenCalledTimes(2);
    expect(getPrs).not.toHaveBeenCalled();
    // Forced for the same reason as history, one step stronger: it is a pure server-side
    // derivation of the billing state and the clock, so the client could not be holding an unsent
    // version of it even in principle. It also goes stale on its own as the window slides.
    expect(getHistoryWindow).toHaveBeenCalledTimes(2);
    // The routine the persister never got to write is now back.
    expect(client.getQueryData(queryKeys.routines(1))).toEqual([{ id: 7, name: 'Push Day' }]);
  });

  // The seesaw this fix must not cause. Two independent optimistic writers park unsynced state in
  // these keys: insertOptimisticExercise (AddEditExerciseModal) for a queued custom exercise, and
  // handleToggleFavorite (ExerciseDetail) for a star tapped offline -- which also carries that
  // exercise's tags and persistent note, since all three live on PersonExerciseDto. liveSession is
  // excluded for the same reason (EndWorkoutSheet nulls it optimistically on end-workout).
  // Refetching any of them at boot would silently discard work the outbox still owes the server.
  it('does NOT refetch the keys that can hold unsynced local state', async () => {
    seedRestoredCache();

    await warmOfflineCache(client, PEOPLE, { afterRestore: true });

    expect(listExercises).not.toHaveBeenCalled();
    expect(listPersonExercises).not.toHaveBeenCalled();
    expect(getLiveSession).not.toHaveBeenCalled();

    // The queued exercise is still selectable, still starred, and still carries its tags and note.
    expect(client.getQueryData(queryKeys.exercises())).toEqual([UNSYNCED_EXERCISE]);
    expect(client.getQueryData(queryKeys.personExercises(1))).toEqual([UNSYNCED_EXERCISE]);
    expect(client.getQueryData(queryKeys.personExercises(1))[0].isFavorite).toBe(true);
    expect(client.getQueryData(queryKeys.personExercises(1))[0].note).toBe('belt on the top set');
  });

  it('is still a no-op while offline, so a boot warm cannot clobber an offline cache', async () => {
    seedRestoredCache();
    onlineManager.setOnline(false);

    await warmOfflineCache(client, PEOPLE, { afterRestore: true });

    expect(listRoutines).not.toHaveBeenCalled();
    expect(getHistory).not.toHaveBeenCalled();
  });

  it('keeps the restored data when a forced refetch fails (lie-fi boot)', async () => {
    seedRestoredCache();
    client.setQueryData(queryKeys.history(1), ['workout-A']);
    getHistory.mockRejectedValue(new Error('Failed to fetch'));

    await expect(warmOfflineCache(client, PEOPLE, { afterRestore: true })).resolves.toBeUndefined();

    // A failed background refetch leaves `data` untouched -- the same guarantee the persisted
    // cache relies on in queryClient.test.js's round-trip test.
    expect(client.getQueryData(queryKeys.history(1))).toEqual(['workout-A']);
  });

  // ── Who gets warmed, once a household is bigger than the cap ────────────────────────────────

  const roster = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}` }));

  /**
   * ⚠️ The whole point of the cap being 6: **nothing changes for the households this product
   * actually has.** A family of 2-5 is entirely inside it, so their warm is exactly what it was
   * before the bound existed. If this fails, the reduction has started costing real users.
   */
  it('warms every person in a household that fits inside the cap', () => {
    for (const size of [1, 2, 3, 4, 5, 6]) {
      const people = roster(size);
      expect(peopleToWarm(people, { selfPersonId: 1, activePersonId: 1 })).toHaveLength(size);
    }
  });

  /**
   * The reduction itself. Unbounded, a 30-athlete team fired 6 queries × 30 people = 180
   * prefetches on every boot, reconnect, tab-focus and 5-minute tick.
   */
  it('caps the fan-out for a household far larger than a family', () => {
    expect(peopleToWarm(roster(30), { selfPersonId: 1, activePersonId: 1 }))
      .toHaveLength(MAX_WARMED_PEOPLE);
  });

  /**
   * ⚠️ The viewer is warmed even when they sort last. For a MEMBER this is the only person they can
   * write to, so dropping them is the one omission that would make the app useless offline rather
   * than merely degraded.
   */
  it('always warms the viewer, however far down the roster they are', () => {
    const warmed = peopleToWarm(roster(30), { selfPersonId: 30, activePersonId: 1 });

    expect(warmed.map((p) => p.id)).toContain(30);
    expect(warmed[0].id).toBe(30);
  });

  // Whoever is on screen is the other certainty. Second, not first: for a member looking at a
  // sibling, their own data still matters more than the one they are only reading.
  it('warms whoever is on screen, right after the viewer', () => {
    const warmed = peopleToWarm(roster(30), { selfPersonId: 30, activePersonId: 25 });

    expect(warmed.map((p) => p.id).slice(0, 2)).toEqual([30, 25]);
  });

  // The same person in both roles must not consume two of the six slots.
  it('does not spend two slots when the viewer is the active person', () => {
    const warmed = peopleToWarm(roster(30), { selfPersonId: 7, activePersonId: 7 });

    expect(warmed).toHaveLength(MAX_WARMED_PEOPLE);
    expect(new Set(warmed.map((p) => p.id)).size).toBe(MAX_WARMED_PEOPLE);
  });

  /**
   * Both ids are legitimately null -- a v1 auth snapshot has no membership, and there is a frame
   * before a person is auto-selected. Degrading to "the first N in the roster" keeps the warm
   * useful rather than emptying it.
   */
  it('still warms a sensible set when neither id is known', () => {
    const warmed = peopleToWarm(roster(30), {});

    expect(warmed).toHaveLength(MAX_WARMED_PEOPLE);
    expect(warmed[0].id).toBe(1);
  });

  // An id that names nobody (a person removed between /me and this call) must not silently cost a
  // slot or throw.
  it('ignores an id that matches no one in the roster', () => {
    const warmed = peopleToWarm(roster(8), { selfPersonId: 999, activePersonId: 3 });

    expect(warmed).toHaveLength(MAX_WARMED_PEOPLE);
    expect(warmed[0].id).toBe(3);
  });

});

// App open with a set still queued: the outbox drains at boot, and that set's scoped History sync can
// already be in flight when the boot warm runs. A prefetch would JOIN it -- the warm then got one
// month back instead of re-verifying every month, and another device's change to any other month
// stayed hidden until the next ordinary sync (reproduced on lower). The warm must replace it with an
// ordinary sync instead.
describe('warmOfflineCache while a scoped History refresh is in flight', () => {
  let client;
  const PERSON = { id: 1, name: 'Nate' };

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.clearAllMocks();
  });

  afterEach(() => client.clear());

  it('sends an ordinary sync rather than joining the scoped one', async () => {
    client.setQueryData(queryKeys.history(PERSON.id), ['restored']);
    getHistory.mockImplementationOnce(() => new Promise(() => {})); // the drained set's scoped sync
    refreshHistory(client, PERSON.id, { sessions: [7], at: ['2026-09-20T10:00:00Z'] });
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));
    getHistory.mockResolvedValue(['synced']);

    await warmOfflineCache(client, [PERSON], { afterRestore: true });

    await vi.waitFor(() => expect(client.getQueryData(queryKeys.history(PERSON.id))).toEqual(['synced']));
    expect(getHistory).toHaveBeenCalledTimes(2);
    expect(getHistory.mock.calls[1][1].scope).toBeNull();
  });

  // The other side of the same rule. An ORDINARY sync already in flight -- a screen's own fetch on
  // mount, or an earlier warm -- is exactly what the warm wants, so it joins it. Cancelling it and
  // sending a second made a fresh sign-in download the whole History twice (a full sync is the most
  // expensive request there is), since the server finishes a request the app has abandoned anyway.
  it('joins an ordinary sync already in flight instead of sending a second', async () => {
    let finish;
    getHistory.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(['synced']); }));
    const screen = client.prefetchQuery({ queryKey: queryKeys.history(PERSON.id), queryFn: () => getHistory(PERSON.id, {}) });
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));

    const warm = warmOfflineCache(client, [PERSON], { afterRestore: true });
    await Promise.resolve();
    finish();
    await Promise.all([screen, warm]);

    expect(getHistory).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(queryKeys.history(PERSON.id))).toEqual(['synced']);
  });

  it('joins an ordinary sync refreshHistory itself has in flight', async () => {
    let finish;
    getHistory.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(['synced']); }));
    refreshHistory(client, PERSON.id); // e.g. a first warm, or the Log tab returning to its list
    await vi.waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1));

    const warm = warmOfflineCache(client, [PERSON], { afterRestore: true });
    await Promise.resolve();
    finish();
    await warm;

    await vi.waitFor(() => expect(client.getQueryData(queryKeys.history(PERSON.id))).toEqual(['synced']));
    expect(getHistory).toHaveBeenCalledTimes(1);
  });
});

// The warm is the second fetcher of liveSession, and the likelier one to be on the wire when
// offline mode is switched on (it runs on boot, reconnect, refocus and every five minutes). Its
// "none" must not erase a workout whose first set is still queued -- lib/liveSession.js.
describe('warmOfflineCache and a workout whose first set has not synced', () => {
  let client;
  const PLACEHOLDER = { id: null, startedAt: '2026-11-02T13:14:00Z' };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    onlineManager.setOnline(true);
    client = new QueryClient();
  });
  afterEach(() => {
    client.clear();
    localStorage.clear();
  });

  it('keeps the placeholder when the server says none and a set is queued', async () => {
    // Old enough that the warm's 30s check refetches it.
    client.setQueryData(queryKeys.liveSession(1), PLACEHOLDER, { updatedAt: Date.now() - 60_000 });
    new MutationObserver(client, { mutationKey: LOG_SET_MUTATION_KEY, mutationFn: () => new Promise(() => {}) })
      .mutate({ mode: 'live', personId: 1, exerciseId: 1, tempId: 'optimistic-a', clientLoggedAt: PLACEHOLDER.startedAt })
      .catch(() => {});

    await warmOfflineCache(client, [{ id: 1 }]);

    expect(getLiveSession).toHaveBeenCalledWith(1);
    expect(client.getQueryData(queryKeys.liveSession(1))).toEqual(PLACEHOLDER);
  });

  it('still takes the server\'s none when nothing is queued', async () => {
    client.setQueryData(queryKeys.liveSession(1), PLACEHOLDER, { updatedAt: Date.now() - 60_000 });

    await warmOfflineCache(client, [{ id: 1 }]);

    expect(getLiveSession).toHaveBeenCalledWith(1);
    expect(client.getQueryData(queryKeys.liveSession(1))).toBeNull();
  });
});
