// Sets logged on the Apple Watch, joining this device's own queue.
//
// The iPhone's native code takes each set from the Watch, stores it and usually saves it to the server
// itself, because this page is frozen while the phone is locked. When the page next runs it is handed
// whatever native still holds, and:
//
//   - a set the server has confirmed is already saved. Only the caches need to hear about it.
//   - any other set becomes an ordinary queued LOG_SET, under the key made at the tap. From then on it is
//     like a set logged on this screen, in every connectivity mode, and native stops sending it.
//
// Both may have sent the same set. The server answers a repeated key with the set it already saved, even
// when the two arrive together (WorkoutSetService#answeringConcurrentCopies).
//
// ⚠️ A confirmed set is never queued again: if it has since been deleted on another device, the key
// matches nothing and the set would come back.
import { queryKeys } from '../api/queryKeys';
import { isSessionEnded } from './endedSessions';
import { deleteQueuedSet } from './offlineSetEdits';
import { DELETE_SET_MUTATION_KEY, LOG_SET_MUTATION_KEY, dispatchDurableWrite, historyScopeFor, refreshHistory } from './queryClient';
import { isTempSetId, resolveSetId } from './setIdMap';

export const watchTempId = (key) => `optimistic-${key}`;

/**
 * Takes the sets native holds, oldest first, and returns the keys it may now forget. `sets`:
 * [{ key, personId, exerciseId, exerciseName, unit, weight, reps, durationSeconds, loggedAt, routineRun,
 *    elapsedSeconds, clockTimed, weightNotRecorded, repsNotRecorded, sent, savedId, sessionId, undone, deleted }]
 * `sent`: native has tried to send it, so the server may hold it. `savedId`: the server's answer.
 * `undone`: Undo was tapped on the Watch. `deleted`: the server has confirmed that too.
 */
export function takeWatchSets(client, sets) {
  const taken = [];
  const changed = new Map(); // personId -> its sessionIds, for sets the server already has
  for (const set of [...sets].sort((a, b) => a.loggedAt - b.loggedAt)) {
    try {
      take(client, set, changed);
      taken.push(set.key);
    } catch (error) {
      // Native keeps it and offers it again: never lost over a fault in one set.
      console.warn('[watch] could not take a set:', error?.message ?? error);
    }
  }
  for (const [personId, sessionIds] of changed) {
    client.invalidateQueries({ queryKey: queryKeys.liveSession(personId) });
    client.invalidateQueries({ queryKey: queryKeys.historyWindow(personId) });
    for (const sessionId of sessionIds) {
      if (sessionId != null) client.invalidateQueries({ queryKey: queryKeys.sessionSets(sessionId).slice(0, 2) });
      refreshHistory(client, personId, historyScopeFor(client, personId, sessionId));
    }
  }
  return taken;
}

function take(client, set, changed) {
  const { personId, exerciseId } = set;
  const target = { personId, exerciseId, sessionId: set.sessionId ?? null };
  if (set.savedId != null) {
    // Taken before native saved it too, and undone since: its copy here must not bring it back.
    if (set.undone && isQueued(client, watchTempId(set.key))) deleteQueuedSet(client, watchTempId(set.key), target);
    if (!changed.has(personId)) changed.set(personId, new Set());
    changed.get(personId).add(set.sessionId ?? null);
    if (set.undone && !set.deleted) {
      dispatchDurableWrite(client, DELETE_SET_MUTATION_KEY, { setId: set.savedId, ...target });
    }
    return;
  }
  if (set.undone && !set.sent) return; // never left the phone

  const tempId = watchTempId(set.key);
  if (!isQueued(client, tempId)) {
    // The provisional workout, as ExerciseDetail's onMutate seeds it: the bar and the green dot show
    // before the server has answered.
    if (!set.undone) {
      client.setQueryData(queryKeys.liveSession(personId), (held) =>
        held && !isSessionEnded(personId, held.id) ? held : { id: null, startedAt: iso(set.loggedAt) });
    }
    dispatchDurableWrite(client, LOG_SET_MUTATION_KEY, {
      mode: 'live',
      personId,
      sessionId: null,
      exerciseId,
      exerciseName: set.exerciseName,
      unit: set.unit,
      weight: set.weight,
      reps: set.reps,
      durationSeconds: set.durationSeconds ?? null,
      // A timed routine saved on the Watch, as its review would have (timedReview.js#rowSet).
      ...(set.elapsedSeconds != null ? { elapsedSeconds: set.elapsedSeconds } : {}),
      ...(set.clockTimed ? { clockTimed: true } : {}),
      ...(set.weightNotRecorded ? { weightNotRecorded: true } : {}),
      ...(set.repsNotRecorded ? { repsNotRecorded: true } : {}),
      tempId,
      idempotencyKey: set.key,
      clientLoggedAt: iso(set.loggedAt),
      routineRun: set.routineRun ?? null,
      // Native's own send may have landed, so deleting it must be a real delete (offlineSetEdits.js).
      ...(set.sent ? { mayHaveBeenSent: true } : {}),
    });
  }
  if (set.undone) deleteQueuedSet(client, tempId, target);
}

const iso = (ms) => new Date(ms).toISOString();

// Offered twice: native was not told in time that the page has it.
function isQueued(client, tempId) {
  return !isTempSetId(resolveSetId(tempId)) || client.getMutationCache().getAll().some(
    (m) => m.options.mutationKey?.[0] === LOG_SET_MUTATION_KEY[0] && m.state.variables?.tempId === tempId,
  );
}
