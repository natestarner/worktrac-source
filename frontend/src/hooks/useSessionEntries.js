import { useRef, useSyncExternalStore } from 'react';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { isTempExerciseId, resolveExerciseId } from '../lib/exerciseIdMap';
import { queryKeys } from '../api/queryKeys';
import { isDeleteQueuedFor, isUnsyncedWrite, landedSessionOf } from '../lib/queryClient';
import { isQueuedSetOf } from '../lib/queuedSetOf';
import { setConfirmedAt, setDeletedAt } from '../lib/confirmedSets';
import { hasDistance } from '../utils/distance';
import { isAssistedLoad } from '../utils/exerciseLoad';

// Every not-yet-synced logSet/createExercise mutation (and every delete made by Remove, which takes an
// exercise off the list), for ANY person -- the only place an offline-logged set exists before it syncs (see offlineSetEdits.js). Covers the brief online
// in-flight window too, so a set never vanishes from the list for the split second between
// dispatch and the confirmed refetch landing. Membership is isUnsyncedWrite (shared with
// ExerciseDetail), so a write that is paused, retrying, OR sitting in a transient error all count
// the same -- see the predicate's own comment in lib/queryClient.js.
//
// Deliberately NOT filtered by personId here -- this is the useSyncExternalStore snapshot, which
// is only recomputed when the mutation cache actually changes (see the dirty-flag cache below), not
// when the personId argument changes. Filtering by person here would return the PREVIOUS person's
// stale snapshot for a full render cycle after switching people (until some unrelated mutation-cache
// event happened to fire and force a recompute) -- exactly the "bleeds across people until you log a
// new set" bug this fixes. The person filter instead lives in the render body below, which re-runs
// on every render including a personId change.
// isUnsyncedWrite, not `status === 'pending'` -- under lie-fi a write's retries settle into 'error'
// while it stays queued and durable, and this list used to silently drop it there even though
// ExerciseDetail still showed the row and the outbox badge still counted it.
const isUnsynced = (m) => isUnsyncedWrite({ status: m.state.status, errorStatus: m.state.error?.status });

function readPendingMutations(queryClient) {
  return queryClient
    .getMutationCache()
    .getAll()
    .filter((m) => {
      const kind = m.options.mutationKey?.[0];
      if (kind === 'deleteSet') return m.state.variables?.removesExercise && (isUnsynced(m) || m.state.status === 'success');
      if (kind !== 'logSet' && kind !== 'createExercise') return false;
      // Saved sets are kept in the snapshot too, for `confirmedAfter` callers; every other caller
      // filters them straight back out in the render body below.
      if (!isUnsynced(m) && !(kind === 'logSet' && m.state.status === 'success')) return false;
      // A create deleted mid-save stays pending until it lands and the DELETE_SET queued behind it
      // runs. The person already watched it go, so it is not listed -- see isDeleteQueuedFor.
      return kind !== 'logSet' || !isDeleteQueuedFor(queryClient, m.state.variables?.tempId);
    });
}

function resolveExerciseName(exerciseId, exercisesById, tempExerciseNames, carriedName) {
  // The dispatch site's own carried name (see ExerciseDetail.jsx's logSetMutation.mutate) beats the
  // catalog/temp-name lookups below, which are rebuilt from live queries that are empty/refetching
  // right after a reload -- see outboxDescribe.js for the same reasoning.
  if (carriedName) return carriedName;
  if (isTempExerciseId(exerciseId)) return tempExerciseNames[exerciseId] || 'a new exercise';
  return exercisesById[exerciseId]?.name || 'an exercise';
}

// The Log tab's "This workout" list (SessionSummary.jsx) is normally sourced entirely from
// the server `history` query (see LogTab.jsx). Offline -- or in the instant before an online
// write settles -- the server has no record of these sets at all; they exist only as pending
// mutations. This merges those in by exerciseId so the list is never empty just because nothing
// has synced yet. Online steady-state (no pending mutations) this is a no-op: it returns
// `serverEntries` unchanged.
//
// `liveOnly` narrows the pending sets to the workout in progress: not a past workout being edited
// (`mode: 'session'`), and not a workout already ended whose creates are still queued
// (endedSessions.js#isCreateInEndedWorkout). `sessionId` narrows them to that one workout instead: the
// past one open on the Log tab (lib/queuedSetOf.js; `liveSessionId` says when it is the live one).
//
// `confirmedAfter` (a time, ms) also keeps sets the server has ALREADY SAVED, if it confirmed them
// after that time -- pass History's dataUpdatedAt, and a saved set stays in the list until a History
// fetched after its save is in hand (lib/confirmedSets.js). Without it a saved set is in neither the
// queue nor History for the round trip in between. Off by default: the Log tab's list is fed by
// History's own refresh and has always accepted that window (SessionSummary#mayHaveServerRows).
//
// `unsaved` are LOG_SET variables nobody has dispatched yet: what a timed routine's finish would save, so its card
// can be read before Done (timed/TimedFinish.jsx). They count like queued ones, and give way to them.
const NONE = [];

export function useSessionEntries({ personId, serverEntries, exercises, liveOnly = false, sessionId = null, liveSessionId = null, confirmedAfter = null, unsaved = NONE }) {
  const queryClient = useQueryClient();

  // getSnapshot must return a referentially-stable value between calls unless the mutation cache
  // actually changed, or useSyncExternalStore re-renders forever -- same fix as useOutboxItems.js.
  const cacheRef = useRef({ snapshot: null, dirty: true });
  const allMutations = useSyncExternalStore(
    (onChange) =>
      queryClient.getMutationCache().subscribe(() => {
        cacheRef.current.dirty = true;
        // Deferred, never called inline -- the MutationCache emits synchronously from inside
        // notifyManager.batch, and a descendant of this hook's component mounting a mutation
        // observer during ITS render makes that emit land mid-render, so calling onChange()
        // directly schedules a React update on this component while a child is rendering
        // ("Cannot update a component (LogTab) while rendering a different component").
        // notifyManager.schedule is exactly what TanStack's own useMutationState does for the
        // same job -- see @tanstack/react-query's useMutationState.js -- so batching and
        // test-mode flushing (notifyManager.setScheduler) stay consistent with the library.
        notifyManager.schedule(onChange);
      }),
    () => {
      if (cacheRef.current.dirty) {
        cacheRef.current.snapshot = readPendingMutations(queryClient);
        cacheRef.current.dirty = false;
      }
      return cacheRef.current.snapshot;
    },
    () => [],
  );

  // Scoped to the active person on every render (not memoized) -- this is what makes a person
  // switch take effect immediately instead of showing the previous person's pending sets.
  const mutations = allMutations.filter(
    (m) =>
      m.state.variables?.personId === personId &&
      (isUnsynced(m) ||
        m.options.mutationKey?.[0] === 'deleteSet' ||
        (confirmedAfter != null && (setConfirmedAt(m.state.variables?.tempId) ?? -Infinity) > confirmedAfter)) &&
      ((!liveOnly && sessionId == null) ||
        m.options.mutationKey?.[0] !== 'logSet' ||
        isQueuedSetOf(queryClient, m.state.variables, { personId, sessionId, liveSessionId })),
  );

  // An exercise taken out of the workout with Remove. History goes on listing it until those deletes have landed
  // and it has been read again, and on a slow connection the row stood there as if nothing had been tapped. The
  // same hand-off as a saved set's, the other way round (lib/confirmedSets.js).
  const shownSession = sessionId ?? liveSessionId;
  const historyAt = queryClient.getQueryState(queryKeys.history(personId))?.dataUpdatedAt ?? 0;
  const removed = new Set(
    mutations
      .filter((m) => m.options.mutationKey?.[0] === 'deleteSet')
      .filter((m) => isUnsynced(m) || (setDeletedAt(m.state.variables.setId) ?? -Infinity) > historyAt)
      .filter((m) => shownSession != null && String(m.state.variables.sessionId ?? landedSessionOf(queryClient, m.state.variables.setId)) === String(shownSession))
      .map((m) => String(resolveExerciseId(m.state.variables.exerciseId))),
  );

  const exercisesById = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const tempExerciseNames = Object.fromEntries(
    mutations
      .filter((m) => m.options.mutationKey?.[0] === 'createExercise')
      .map((m) => [m.state.variables?.tempId, m.state.variables?.name])
      .filter(([tempId]) => tempId),
  );

  const pendingByExercise = new Map();
  const queued = mutations.filter((m) => m.options.mutationKey?.[0] === 'logSet').map((m) => m.state.variables);
  for (const vars of [...queued, ...unsaved.filter((set) => !queued.some((q) => q?.tempId === set.tempId))]) {
    if (!vars) continue;
    if (!pendingByExercise.has(vars.exerciseId)) {
      pendingByExercise.set(vars.exerciseId, {
        exerciseId: vars.exerciseId,
        exerciseName: resolveExerciseName(vars.exerciseId, exercisesById, tempExerciseNames, vars.exerciseName),
        sets: [],
      });
    }
    pendingByExercise.get(vars.exerciseId).sets.push({
      id: vars.tempId,
      weight: vars.weight,
      reps: vars.reps,
      durationSeconds: vars.durationSeconds ?? null,
      ...(hasDistance(vars) ? { distance: vars.distance, distanceUnit: vars.distanceUnit } : {}),
      unit: vars.unit,
      // The server says so on every set it sends (SetSummaryDto).
      ...(isAssistedLoad(exercisesById[vars.exerciseId]?.loadType) ? { assisted: true } : {}),
      ...(vars.clientLoggedAt ? { loggedAt: vars.clientLoggedAt } : {}),
      // A timed routine's review facts (phase 5): the folds rank on them (formulas.js#ranksOnValue).
      ...(vars.elapsedSeconds != null ? { elapsedSeconds: vars.elapsedSeconds } : {}),
      ...(vars.clockTimed ? { clockTimed: true } : {}),
      ...(vars.weightNotRecorded ? { weightNotRecorded: true } : {}),
      ...(vars.repsNotRecorded ? { repsNotRecorded: true } : {}),
      // Marked while still queued (lib/warmupMark.js).
      ...(vars.warmup ? { warmup: true } : {}),
      // The routine it was logged in, until History says so itself (utils/routineTrends.js).
      ...(vars.routineRun?.key ? { routineRun: vars.routineRun } : {}),
      optimistic: true,
    });
  }

  // Clone rather than mutate -- serverEntries comes straight from the history query cache, which
  // must never be written to outside a query update.
  const merged = serverEntries
    .filter((entry) => !removed.has(String(entry.exerciseId)))
    .map((entry) => ({ ...entry, sets: [...entry.sets] }));
  const mergedByExerciseId = new Map(merged.map((entry) => [entry.exerciseId, entry]));
  for (const [exerciseId, pendingEntry] of pendingByExercise) {
    const existing = mergedByExerciseId.get(exerciseId);
    if (existing) existing.sets.push(...pendingEntry.sets);
    else merged.push(pendingEntry);
  }
  return merged;
}
