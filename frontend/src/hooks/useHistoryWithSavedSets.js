import { useMemo } from 'react';
import { useMutationState } from '@tanstack/react-query';
import { useHistory } from './useHistory';
import { DELETE_SET_MUTATION_KEY, EDIT_SET_MUTATION_KEY, isDeadWrite } from '../lib/queryClient';
import { setConfirmedAt } from '../lib/confirmedSets';
import { resolveExerciseId } from '../lib/exerciseIdMap';
import { historyWithSavedSets } from '../utils/exerciseSummaryFromHistory';

// The sets History holds for one exercise, each claimable once by a saved set of the same workout that
// reads the same.
function setsHeld(history, exerciseId) {
  const reads = (set) => [Number(set.weight), set.reps, set.durationSeconds ?? null, set.unit, Number(set.distance ?? 0)].join('|');
  const left = new Map();
  for (const session of history || []) {
    const entry = session.entries.find((e) => e.exerciseId === exerciseId);
    if (entry) left.set(session.id, entry.sets.map(reads));
  }
  return {
    claim({ session, set }) {
      const sets = left.get(session.id) ?? [];
      const at = sets.indexOf(reads(set));
      if (at === -1) return false;
      sets.splice(at, 1);
      return true;
    },
  };
}

// History for one exercise, plus the sets the server has saved since History was last fetched.
//
// Every save refreshes History, but that refresh is a second request and it can fail on its own: the
// sets are saved, the refresh gives up after its retries, and if the connection then goes, History
// stays a workout behind for the whole outage. "Last time" and the weight it prefills came from
// there, so they named the workout BEFORE last, with nothing on screen to say so. The save's own
// response already holds the set and its session, so it is read from that instead of waiting.
//
// The hand-off is the PRs board's (lib/confirmedSets.js): a set counts from here only until a History
// fetched after its save is in hand, so the two never both supply it.
//
// `exceptSessionId` is the workout on screen. Its sets are ExerciseDetail's displaySets already, and
// they must not become the prior a set is judged against.
//
// Saved writes stay in memory for a day (KEEP_SAVED_WRITES_MS) and not across a reload, so this covers
// the visit to the gym, not a reload with no signal; a reload with signal refreshes History itself.
export function useHistoryWithSavedSets(personId, exerciseId, exceptSessionId) {
  const { history, loading, updatedAt } = useHistory(personId);

  const saved = useMutationState({
    filters: {
      mutationKey: ['logSet', personId],
      status: 'success',
      // Resolved, like ExerciseDetail's own readers: a set queued on a just-created exercise is keyed
      // under its temp id.
      predicate: (m) => resolveExerciseId(m.options.mutationKey?.[2]) === resolveExerciseId(exerciseId),
    },
    select: (m) => ({
      tempId: m.state.variables?.tempId,
      set: m.state.data?.set,
      session: m.state.data?.session,
    }),
  });
  // An edit or delete of one of those sets, by either id it can be queued under (offlineSetEdits.js).
  const selectChange = (m) => ({
    setId: m.state.variables?.setId,
    weight: m.state.variables?.weight,
    reps: m.state.variables?.reps,
    durationSeconds: m.state.variables?.durationSeconds ?? null,
    distance: m.state.variables?.distance,
    distanceUnit: m.state.variables?.distanceUnit,
    warmup: m.state.variables?.warmup,
    dead: isDeadWrite({
      status: m.state.status,
      errorStatus: m.state.error?.status,
      errorCode: m.state.error?.code,
      errorTerminal: m.state.error?.terminal,
    }),
  });
  const edits = useMutationState({ filters: { mutationKey: EDIT_SET_MUTATION_KEY }, select: selectChange });
  const deletes = useMutationState({ filters: { mutationKey: DELETE_SET_MUTATION_KEY }, select: selectChange });

  const merged = useMemo(() => {
    const isFor = (s) => (change) => !change.dead && (change.setId === s.tempId || change.setId === s.set.id);
    const exercise = resolveExerciseId(exerciseId);
    const fetchedAt = updatedAt ?? 0;
    const inHistory = setsHeld(history, exercise);
    const missing = saved
      .filter((s) => s.set && s.session?.id != null && s.session.id !== exceptSessionId)
      .filter((s) => {
        // Confirmed after History was fetched doesn't mean missing from it: a save whose answer was lost
        // is in History before a retry confirms it here. History's sets carry no id, so each saved set
        // claims one that reads the same.
        return !inHistory.claim(s) && (setConfirmedAt(s.tempId) ?? -Infinity) > fetchedAt;
      })
      .filter((s) => !deletes.some(isFor(s)))
      .map((s) => {
        // The latest one. (Not findLast, which iOS has only since 15.4; the app supports 15.0.)
        const its = edits.filter(isFor(s));
        const edit = its[its.length - 1];
        if (!edit) return { session: s.session, set: s.set };
        const { weight, reps, durationSeconds, distance, distanceUnit } = edit;
        // No distance on the edit leaves the set's own, as the server does.
        const went = distance != null ? { distance: distance || null, distanceUnit: distance ? distanceUnit : null } : {};
        // Nor does one that says nothing of a warm-up take the mark off.
        const warmup = its.filter((e) => e.warmup != null).pop()?.warmup ?? s.set.warmup;
        return { session: s.session, set: { ...s.set, weight, reps, durationSeconds, ...went, warmup } };
      });
    return historyWithSavedSets(history, exercise, missing);
  }, [history, updatedAt, saved, edits, deletes, exerciseId, exceptSessionId]);

  return { history, historyWithSaved: merged, loading };
}
