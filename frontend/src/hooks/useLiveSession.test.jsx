import { MutationObserver, QueryClient, QueryClientProvider, dehydrate, hydrate, onlineManager } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_LOADED_AT, useLiveSession } from './useLiveSession';
import { markSessionEnded } from '../lib/endedSessions';
import { LOG_SET_MUTATION_KEY, persistOptions } from '../lib/queryClient';
import { queryKeys } from '../api/queryKeys';
import { getLiveSession } from '../api/sessions';

vi.mock('../api/sessions', () => ({ getLiveSession: vi.fn() }));

function renderWithClient(client, personId) {
  return renderHook(() => useLiveSession(personId), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

// Ending a workout clears the liveSession query entry, but that clear only reaches disk on the
// persister's next throttled tick. swUpdate.js's tryForceUpdate silently reloads on ordinary
// navigation whenever a new SW build is available (always true just after a deploy), so a reload
// inside that window hydrates a snapshot from BEFORE the end and the finished session comes back
// carrying a REAL id -- which contextSessionId then treats as live, rendering that session's
// still-cached sets under "This workout". Only reproducible with the service worker, which is why
// this only ever showed on lower (SW is disabled in vite dev and Vitest).
describe('useLiveSession suppresses a session this device already ended', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    getLiveSession.mockImplementation(() => new Promise(() => {})); // offline: never resolves
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('ignores an ended session restored from the persisted cache after a reload', () => {
    const endedSession = { id: 101, startedAt: '2026-08-07T11:19:00Z' };

    // Mid-workout, and this is what the persister has on disk.
    const beforeEnd = new QueryClient();
    beforeEnd.setQueryData(queryKeys.liveSession(7), endedSession);
    const onDisk = dehydrate(beforeEnd, persistOptions.dehydrateOptions);

    // End the workout -- the marker is written synchronously, unlike the throttled persist.
    markSessionEnded(7, endedSession.id);

    // The reload beats that persist, so boot restores the finished session.
    const afterReload = new QueryClient();
    hydrate(afterReload, onDisk);
    expect(afterReload.getQueryData(queryKeys.liveSession(7))).toEqual(endedSession);

    const { result } = renderWithClient(afterReload, 7);

    // The hook must not report it as live, or contextSessionId picks up a real id for a finished
    // session and its cached sets render as "This workout".
    expect(result.current.session).toBeNull();
  });

  it('still reports a genuinely new session started after the ended one', () => {
    markSessionEnded(7, 101);

    const client = new QueryClient();
    const newSession = { id: 102, startedAt: '2026-08-07T12:00:00Z' };
    client.setQueryData(queryKeys.liveSession(7), newSession);

    const { result } = renderWithClient(client, 7);

    // Session ids are never reused, so the marker can only ever match the one it was written for.
    expect(result.current.session).toEqual(newSession);
  });

  it('scopes the marker per person', () => {
    markSessionEnded(7, 101);

    const client = new QueryClient();
    const otherPersonsSession = { id: 101, startedAt: '2026-08-07T12:00:00Z' };
    client.setQueryData(queryKeys.liveSession(8), otherPersonsSession);

    const { result } = renderWithClient(client, 8);

    expect(result.current.session).toEqual(otherPersonsSession);
  });
});

// The mirror image of the guard above, and the reason `staleTime` here is a function rather than a
// number. There the restored entry carried a REAL id for a session that was over; here it carries a
// provisional `{ id: null }` that the CLIENT invented in logSetMutation.onMutate while no session
// had synced yet. Its dataUpdatedAt therefore describes the moment we made it up -- and once that
// survives a reload it satisfies this query's staleTime, the global 60s default AND
// offlineCacheWarm's 30s check, so nothing ever asks the server for the real session id.
// contextSessionId then stays null, the sessionSets query never runs, and the person's own sets
// vanish from "This workout" despite having synced fine.
// See docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md.
//
// Suppression would be wrong here (that would kill the offline "Workout in progress" banner) --
// what it needs is to never count as fresh.
describe('useLiveSession revalidates a provisional session restored from the persisted cache', () => {
  const PROVISIONAL = { id: null, startedAt: '2026-08-12T09:00:00Z' };
  const REAL = { id: 101, startedAt: '2026-08-12T09:00:00Z' };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    onlineManager.setOnline(true);
  });

  // Round-trips through the app's REAL persistOptions rather than asserting by inspection, so this
  // reproduces what a reload actually restores -- including the dataUpdatedAt that is the whole bug.
  function reloadWith(entries, { updatedAt } = {}) {
    const beforeReload = new QueryClient();
    entries.forEach(([personId, data]) =>
      beforeReload.setQueryData(queryKeys.liveSession(personId), data, updatedAt ? { updatedAt } : undefined),
    );
    const onDisk = dehydrate(beforeReload, persistOptions.dehydrateOptions);

    const afterReload = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    hydrate(afterReload, onDisk);
    return afterReload;
  }

  // Nothing else in the app can correct this: liveSession is deliberately NOT on
  // offlineCacheWarm's refreshAfterRestore list (EndWorkoutSheet optimistically nulls it),
  // and after the outbox has drained there is no replaying write left whose onSettled would
  // invalidate it. The refetch has to come from the hook itself.
  it('refetches it on mount and reports the real session', async () => {
    getLiveSession.mockResolvedValue(REAL);
    const client = reloadWith([[7, PROVISIONAL]]);
    // It survived the round trip looking perfectly fresh -- that is the trap, not an aside.
    expect(client.getQueryData(queryKeys.liveSession(7))).toEqual(PROVISIONAL);

    const { result } = renderWithClient(client, 7);

    await waitFor(() => expect(result.current.session).toEqual(REAL));
    expect(getLiveSession).toHaveBeenCalledWith(7);
  });

  // The other half: this must not degrade into "always refetch". A real session inside the 10s
  // window is a genuine server answer and still paints without a request.
  it('leaves a restored REAL session inside the 10s window alone', async () => {
    getLiveSession.mockResolvedValue({ id: 999, startedAt: '2026-08-12T10:00:00Z' });
    const client = reloadWith([[7, REAL]]);

    const { result } = renderWithClient(client, 7);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getLiveSession).not.toHaveBeenCalled();
    expect(result.current.session).toEqual(REAL);
  });

  // Offline the revalidation simply pauses, so the placeholder keeps rendering. If this ever
  // blanked, a reload mid-outage would lose the "Workout in progress" banner and the pill dot for
  // the rest of the outage -- trading one bug for a worse one.
  it('keeps rendering the placeholder while offline instead of blanking it', async () => {
    onlineManager.setOnline(false);
    getLiveSession.mockImplementation(() => new Promise(() => {}));
    const client = reloadWith([[7, PROVISIONAL]]);

    const { result } = renderWithClient(client, 7);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.session).toEqual(PROVISIONAL);
  });

  // staleTime is resolved per Query, not once for the hook -- so one person holding a provisional
  // session cannot drag another person's cache entry into a refetch. Per-person isolation is the
  // one property this whole area is least allowed to get wrong.
  it('revalidates only the person whose session is provisional', async () => {
    getLiveSession.mockResolvedValue(REAL);
    const othersSession = { id: 55, startedAt: '2026-08-12T08:00:00Z' };
    const client = reloadWith([
      [7, PROVISIONAL],
      [8, othersSession],
    ]);

    renderWithClient(client, 7);
    renderWithClient(client, 8);

    await waitFor(() => expect(getLiveSession).toHaveBeenCalledWith(7));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getLiveSession).not.toHaveBeenCalledWith(8);
    expect(client.getQueryData(queryKeys.liveSession(8))).toEqual(othersSession);
  });

  // The sibling trap: a restored `null` ("no live session"). Logging the first set online turns
  // null into a real session, but the persister writes at most once a second -- so a reload inside
  // that second (swUpdate's post-deploy reload) restores the pre-log null looking fresh, and the
  // workout just started shows as "Last time" instead of "This workout".
  // docs/incidents/2026-09-22-restored-no-session-hides-first-set.md
  //
  // Stamped just before this "page" loaded -- i.e. restored from disk -- yet well inside the 10s
  // staleTime, which is the whole trap: without the restored-null rule this reads as fresh.
  it('refetches a "no session" restored from disk and reports the real one', async () => {
    getLiveSession.mockResolvedValue(REAL);
    const client = reloadWith([[7, null]], { updatedAt: PAGE_LOADED_AT - 1 });

    const { result } = renderWithClient(client, 7);

    await waitFor(() => expect(result.current.session).toEqual(REAL));
  });

  // ⚠️ The regression the first version of that fix caused. EndWorkoutSheet writes null
  // DURING the page; revalidating it right away fetched the session back while the end was still
  // on its way to the server, into the raw cache -- and the next workout inherited its sets. A null
  // written this page must keep the old 10s trust.
  it('does NOT refetch a "no session" written during this page (ending a workout)', async () => {
    getLiveSession.mockResolvedValue(REAL);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(queryKeys.liveSession(7), null);

    const { result } = renderWithClient(client, 7);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getLiveSession).not.toHaveBeenCalled();
    expect(result.current.session).toBeNull();
  });
});

// A "no live workout" answer the hook asked for BEFORE a workout's first set lands AFTER it -- a
// fetch already on the wire when offline mode was switched on (the network still works there), or
// a revalidation online while that set is still saving. It used to replace the placeholder the set
// had just seeded: the session bar went blank, and the next set started the workout over from its
// own time, which split the end-workout recap. lib/liveSession.js keeps the placeholder while the
// person has a set queued; e2e: parity-session-recap's "late live-session answer".
describe('useLiveSession keeps a workout whose first set has not synced', () => {
  const PLACEHOLDER = { id: null, startedAt: '2026-11-02T13:14:00Z' };

  function queueSet(client, personId) {
    new MutationObserver(client, { mutationKey: LOG_SET_MUTATION_KEY, mutationFn: () => new Promise(() => {}) })
      .mutate({ mode: 'live', personId, exerciseId: 1, tempId: `optimistic-${personId}`, clientLoggedAt: PLACEHOLDER.startedAt })
      .catch(() => {});
  }

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    onlineManager.setOnline(true);
  });
  afterEach(() => {
    localStorage.clear();
  });

  it('a "none" answer asked for before the first set does not erase that set\'s workout', async () => {
    let answer;
    getLiveSession.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderWithClient(client, 7);
    await waitFor(() => expect(getLiveSession).toHaveBeenCalledWith(7));

    // The first set is logged while that fetch is still out (ExerciseDetail's onMutate).
    client.setQueryData(queryKeys.liveSession(7), PLACEHOLDER);
    queueSet(client, 7);
    await waitFor(() => expect(result.current.session).toEqual(PLACEHOLDER));
    answer(null);

    await waitFor(() => expect(client.getQueryState(queryKeys.liveSession(7)).fetchStatus).toBe('idle'));
    expect(result.current.session).toEqual(PLACEHOLDER);
  });

  it('still clears a placeholder with no set behind it', async () => {
    let answer;
    getLiveSession.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderWithClient(client, 7);
    await waitFor(() => expect(getLiveSession).toHaveBeenCalledWith(7));

    client.setQueryData(queryKeys.liveSession(7), PLACEHOLDER);
    // While the fetch is pending the hook already reads null, so assert the placeholder first --
    // otherwise the check below passes before the answer has landed at all.
    await waitFor(() => expect(result.current.session).toEqual(PLACEHOLDER));
    answer(null);

    await waitFor(() => expect(client.getQueryState(queryKeys.liveSession(7)).fetchStatus).toBe('idle'));
    await waitFor(() => expect(result.current.session).toBeNull());
  });
});

// An iPad left open on Log while the workout began on the phone: its "no workout" was minutes old.
describe('useLiveSession looks again when an exercise opens', () => {
  const at = (age) => {
    vi.clearAllMocks();
    getLiveSession.mockResolvedValue({ id: 9, startedAt: '2026-12-30T10:00:00Z' });
    const client = new QueryClient();
    client.setQueryData(queryKeys.liveSession(7), null);
    const hook = renderHook(({ openExercise }) => useLiveSession(7, { openExercise }), {
      initialProps: { openExercise: null },
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    client.setQueryData(queryKeys.liveSession(7), null, { updatedAt: Date.now() - age });
    vi.clearAllMocks();
    hook.rerender({ openExercise: 4 });
    return hook;
  };

  it('finds the workout begun on another device', async () => {
    const { result } = at(-1); // written during this page, so fresh
    expect(getLiveSession).not.toHaveBeenCalled();
    expect(result.current.session).toBeNull();

    const later = at(60_000);
    await waitFor(() => expect(later.result.current.session?.id).toBe(9));
  });
});
