import { useCallback, useEffect } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { isSessionEnded } from '../lib/endedSessions';
import { fetchLiveSession } from '../lib/liveSession';

// When this document started. A cache entry whose dataUpdatedAt is older came off disk; anything
// fetched or written during this page is newer. Exported for the tests, which have to stamp a
// restored entry on the far side of it.
export const PAGE_LOADED_AT = Date.now();

// The one query of a person's live workout, whether one person's is read or several people's at once.
function liveSessionQuery(queryClient, personId) {
  return {
    queryKey: queryKeys.liveSession(personId),
    queryFn: () => fetchLiveSession(queryClient, personId),
    enabled: !!personId,
    // The dot has to reflect reality promptly; keep it fresher than the global default and lean on
    // window-focus refetch to catch a session started/ended on another device.
    //
    // ...EXCEPT for the provisional { id: null } session that ExerciseDetail's logSetMutation
    // onMutate seeds while no session has synced yet. That entry was never fetched from anywhere --
    // the client invented it -- so its dataUpdatedAt records the moment we made it up, not an answer
    // from the server. It is persisted like any other entry, and across a reload that timestamp
    // becomes a lie that satisfies every freshness check there is: this 10s staleTime, the global
    // 60s default, and offlineCacheWarm's 30s. Nothing then asks the server for the real session, so
    // contextSessionId stays null, the sessionSets query never runs (it's enabled on that id), and
    // the person's own set list is simply gone from "This workout" even though the sets synced fine.
    // See docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md.
    //
    // Zero means "always revalidate": online it resolves to the real id on the next tick; offline
    // the refetch just pauses and the placeholder keeps rendering, so the "Session in progress"
    // banner and the person-pill dot are unaffected. Per-query, so only the person actually holding
    // a provisional session refetches.
    //
    // ...AND for a `null` ("no live session") RESTORED FROM DISK, the sibling of the same trap.
    // Logging the first set of a workout online turns this entry from null into a real session,
    // but the query persister is throttled at 1s -- so a reload inside that second (swUpdate's
    // silent post-deploy reload is the everyday case) restores the pre-log null with a recent
    // dataUpdatedAt. At 10s that counted as fresh: no refetch, contextSessionId null, and the
    // workout just started showed up as "Last time" instead of "This workout".
    //
    // ⚠️ ONLY a restored null, never one written during this page. EndWorkoutSheet writes
    // null too, and revalidating THAT immediately fetches the session back while the end is still
    // on its way to the server -- into the raw cache, where ExerciseDetail's `prev ?? provisional`
    // then keeps it, so the next workout inherited the ended one's sets. (isSessionEnded only
    // filters this hook's return value, not the cache.) A restored entry is recognisable because
    // its dataUpdatedAt predates this document; anything written since cannot.
    // See docs/incidents/2026-09-22-restored-no-session-hides-first-set.md.
    staleTime: (q) => {
      const data = q.state.data;
      if (data && data.id == null) return 0;
      if (data === null && q.state.dataUpdatedAt < PAGE_LOADED_AT) return 0;
      return 10 * 1000;
    },
  };
}

// Backed by a single shared query keyed on personId, so EVERY consumer of a person's live
// session -- the green dot on that person's pill AND the "Session in progress" banner in the Log
// tab -- reads the exact same cache entry and stays in lockstep. Previously each person pill held
// its own fetched-once-never-refreshed copy while the banner refreshed independently, which is why
// the dot drifted out of sync. Now a mutation (log a set / end a workout) invalidates this key and
// both update together.
//
// `openExercise` (the Log screen): opening an exercise looks again, once the answer is 10s old. A device left open
// on Log otherwise never heard of a workout begun on another one, and showed its sets as "Last time · Today".
export function useLiveSession(personId, { openExercise = null } = {}) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (personId && openExercise != null) queryClient.prefetchQuery(liveSessionQuery(queryClient, personId));
  }, [queryClient, personId, openExercise]);

  const query = useQuery(liveSessionQuery(queryClient, personId));

  // Invalidates the shared key so all observers (every pill + the banner) refetch together, not
  // just this one caller's copy.
  const refetch = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.liveSession(personId) }),
    [queryClient, personId],
  );

  // Suppress a session this device has already ended. The query entry can come back from the
  // persisted cache after a silent service-worker reload that beat the throttled persist of the
  // end (see endedSessions.js) -- and unlike the `{ id: null }` offline placeholder, a restored
  // one carries a REAL id, so contextSessionId would treat that finished session as live and
  // render its still-cached sets under "This workout". Online this self-corrects on the next
  // refetch; offline nothing can, so the guard is what closes it.
  const session = query.data ?? null;
  const suppressed = isSessionEnded(personId, session?.id);

  return {
    session: suppressed ? null : session,
    loading: query.isLoading,
    isFetching: query.isFetching,
    refetch,
  };
}

// Which of these people have a workout going, by the same entries and the same rule as each one's green dot.
export function useLivePeople(personIds) {
  const queryClient = useQueryClient();
  const queries = useQueries({ queries: personIds.map((id) => liveSessionQuery(queryClient, id)) });
  return new Set(personIds.filter((id, i) => queries[i].data && !isSessionEnded(id, queries[i].data.id)));
}
