import {
  queryClient as defaultClient,
  enqueueOutboxWrite,
  isUnsyncedWrite,
  pendingLiveSetCreates,
  END_WORKOUT_MUTATION_KEY,
  LOG_SET_MUTATION_KEY,
} from './queryClient';
import { queryKeys } from '../api/queryKeys';
import { markCreatesEnded, markSessionEnded } from './endedSessions';
import { flattenHistory } from './historySync';

// Ending one person's live workout on this device: THE way, shared by the end sheet
// (EndWorkoutSheet) and a discarded timed routine's empty workout (TimedReview). A durable
// END_WORKOUT write, so it is the same in every connectivity mode.
//
// `clearRestTimer(personId)` is UIContext's; `clearAppRestTimer()` AppStateContext's setRestTimer({}).
// `endedAt`: when it was ended somewhere else first (the Apple Watch), an ISO time; otherwise now.
export function endWorkoutNow(personId, { clearRestTimer, clearAppRestTimer, endedAt = null }, client = defaultClient) {
  // Record the ended id SYNCHRONOUSLY before touching the query cache. The cache clear below only
  // reaches disk on the persister's next throttled tick, so a silent service-worker reload can
  // restore this finished session and -- because it carries a real id -- have it treated as live.
  // See endedSessions.js; useLiveSession consults this marker.
  const endedId = client.getQueryData(queryKeys.liveSession(personId))?.id;
  markSessionEnded(personId, endedId);
  // No id yet -- the workout's sets have not synced, so its session does not exist on this device
  // under any id. Record the sets instead, so the session they create is marked ended the moment
  // it lands rather than written back as live (see endedSessions.js#markCreatesEnded). A known id
  // is already covered above, so this runs only for the placeholder.
  if (endedId == null) markCreatesEnded(personId, pendingLiveSetCreates(client, personId));
  // Optimistically clear the live session so the green dot and the session bar clear instantly --
  // offline included, where the durable end-workout write only settles on reconnect.
  client.setQueryData(queryKeys.liveSession(personId), null);
  // Both copies, in the same synchronous step. Clearing only the in-memory one leaves the
  // persisted start behind for AppShell to resume on the next mount -- a rest timer for a workout
  // that is over, which is the same class of resurrection endedSessions.js exists to prevent for
  // the live session itself.
  clearRestTimer?.(personId);
  clearAppRestTimer?.();
  // The tap's time travels with the write, so the workout ends when it was ended, not when the
  // queued end reaches the server.
  enqueueOutboxWrite(END_WORKOUT_MUTATION_KEY, { personId, endedAt: endedAt ?? new Date().toISOString() });
}

// Whether this device knows of ANY set in the person's live workout: a queued live set, a set in its
// History, or a set the Log screen has seeded. Anything it cannot rule out counts as a set, so a
// caller ending an "empty" workout on this answer never ends one with work in it.
export function liveWorkoutHasSets(personId, client = defaultClient) {
  const queued = client
    .getMutationCache()
    .getAll()
    .some(
      (m) =>
        m.options.mutationKey?.[0] === LOG_SET_MUTATION_KEY[0] &&
        m.state.variables?.personId === personId &&
        m.state.variables?.mode !== 'session' &&
        isUnsyncedWrite({ status: m.state.status, errorStatus: m.state.error?.status }),
    );
  if (queued) return true;
  const live = client.getQueryData(queryKeys.liveSession(personId));
  if (live?.id == null) return false;
  const held = flattenHistory(client.getQueryData(queryKeys.history(personId))).find(
    (s) => String(s.id) === String(live.id),
  );
  if (held?.entries?.some((e) => (e.sets?.length ?? 0) > 0)) return true;
  return client
    .getQueriesData({ queryKey: queryKeys.sessionSets(live.id).slice(0, 2) })
    .some(([, data]) => Array.isArray(data) && data.length > 0);
}
