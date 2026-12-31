import { useMemo } from 'react';
import { useMutationState } from '@tanstack/react-query';
import { useHistory } from './useHistory';
import { DELETE_SET_MUTATION_KEY, EDIT_SET_MUTATION_KEY, END_WORKOUT_MUTATION_KEY, LOG_SET_MUTATION_KEY, isDeadWrite } from '../lib/queryClient';
import { setConfirmedAt } from '../lib/confirmedSets';
import { isCreateInEndedWorkout, isSessionEnded } from '../lib/endedSessions';
import { resolveExerciseId } from '../lib/exerciseIdMap';
import { isSetOfExercise } from '../lib/queuedSetOf';
import { historyWithSavedSets } from '../utils/exerciseSummaryFromHistory';
import { isAssistedLoad } from '../utils/exerciseLoad';
import { useExercises } from './useExercises';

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

const isDead = (m) =>
  isDeadWrite({
    status: m.state.status,
    errorStatus: m.state.error?.status,
    errorCode: m.state.error?.code,
    errorTerminal: m.state.error?.terminal,
  });

// The sets still queued from workouts already ended, each as { session, set, tempId, exerciseId }.
//
// Such a workout has no id here, and its sets don't say which workout they are of. The queue does: it
// replays in order, so a set belongs to the first End queued behind it.
//
// Once the first of them is saved, the server has the workout, still open until that End lands, and only
// one can be open at a time. So the sets of the EARLIEST End join it: `known` is every workout the server
// has told us of. Also when the answer to that first save was lost, by its start, which is that set's time.
function queuedWorkouts(personId, sets, ends, known) {
  const waiting = sets
    .filter((vars) => isCreateInEndedWorkout(personId, vars.tempId))
    .sort((a, b) => (a.enqueueSeq ?? 0) - (b.enqueueSeq ?? 0));
  const queuedEnds = ends.filter((e) => e.queued).map((e) => e.enqueueSeq ?? 0).sort((a, b) => a - b);
  const byEnd = new Map();
  for (const vars of waiting) {
    const end = queuedEnds.find((seq) => seq > (vars.enqueueSeq ?? 0)) ?? null;
    if (!byEnd.has(end)) byEnd.set(end, []);
    byEnd.get(end).push(vars);
  }
  return [...byEnd].flatMap(([end, group]) => {
    const startedAt = group[0].clientLoggedAt;
    const at = Date.parse(startedAt);
    const session =
      known.find((s) => Date.parse(s.startedAt) === at) ??
      (end === queuedEnds[0]
        ? known.find(
            (s) =>
              s.endedAt == null &&
              isSessionEnded(personId, s.id) &&
              Date.parse(s.startedAt) <= at &&
              // Its End has landed since, and this copy is from before that.
              !ends.some((e) => !e.queued && Date.parse(e.endedAt) >= Date.parse(s.startedAt) && Date.parse(e.endedAt) <= at),
          )
        : null) ??
      { id: `queued:${group[0].tempId}`, startedAt };
    return group.map((vars) => ({ session, tempId: vars.tempId, exerciseId: vars.exerciseId, set: vars.set }));
  });
}

// History for one exercise (`exerciseId` null: for all of them), plus the sets it does not hold yet: those the server has saved since it was
// last fetched, and those still queued from a workout already ended.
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
// A workout ended with no signal is the same gap, for longer: nothing of it is saved, and ExerciseDetail
// lists only the workout in progress. So "Last time", the prefill and the records all read the workout
// before it until the queue drained (2026-12-27). A queued set of the workout in progress never counts here.
//
// `waitingIds`: the workouts in it that hold a set still queued (useWaitingWorkouts).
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
      mutationKey: LOG_SET_MUTATION_KEY,
      status: 'success',
      predicate: exerciseId != null ? isSetOfExercise(personId, exerciseId) : (m) => m.state.variables?.personId === personId,
    },
    select: (m) => ({
      tempId: m.state.variables?.tempId,
      exerciseId: m.state.variables?.exerciseId,
      set: m.state.data?.set,
      session: m.state.data?.session,
    }),
  });
  // Every exercise's, because a workout starts at its first set, whichever exercise that was.
  const queued = useMutationState({
    filters: {
      mutationKey: LOG_SET_MUTATION_KEY,
      predicate: (m) =>
        m.state.status !== 'success' && !isDead(m) && m.state.variables?.personId === personId && m.state.variables?.mode !== 'session',
    },
    select: (m) => {
      const v = m.state.variables;
      return {
        tempId: v.tempId,
        exerciseId: v.exerciseId,
        enqueueSeq: v.enqueueSeq,
        clientLoggedAt: v.clientLoggedAt,
        set: {
          weight: v.weight,
          reps: v.reps,
          durationSeconds: v.durationSeconds ?? null,
          unit: v.unit,
          elapsedSeconds: v.elapsedSeconds ?? null,
          clockTimed: v.clockTimed || null,
          weightNotRecorded: v.weightNotRecorded || null,
          repsNotRecorded: v.repsNotRecorded || null,
          distance: v.distance || null,
          distanceUnit: v.distance ? v.distanceUnit : null,
          warmup: v.warmup || null,
        },
      };
    },
  });
  const ends = useMutationState({
    filters: { mutationKey: END_WORKOUT_MUTATION_KEY, predicate: (m) => m.state.variables?.personId === personId && !isDead(m) },
    select: (m) => ({
      enqueueSeq: m.state.variables.enqueueSeq,
      endedAt: m.state.variables.endedAt,
      queued: m.state.status !== 'success',
    }),
  });
  const { exercises } = useExercises();
  // An edit or delete of one of those sets, by either id it can be queued under (offlineSetEdits.js).
  const selectChange = (m) => ({
    setId: m.state.variables?.setId,
    weight: m.state.variables?.weight,
    reps: m.state.variables?.reps,
    durationSeconds: m.state.variables?.durationSeconds ?? null,
    distance: m.state.variables?.distance,
    distanceUnit: m.state.variables?.distanceUnit,
    warmup: m.state.variables?.warmup,
    dead: isDead(m),
  });
  const edits = useMutationState({ filters: { mutationKey: EDIT_SET_MUTATION_KEY }, select: selectChange });
  const deletes = useMutationState({ filters: { mutationKey: DELETE_SET_MUTATION_KEY }, select: selectChange });

  const { merged, waitingIds } = useMemo(() => {
    const isFor = (s) => (change) => !change.dead && (change.setId === s.tempId || change.setId === s.set.id);
    const fetchedAt = updatedAt ?? 0;
    const landed = saved.filter((s) => s.set && s.session?.id != null);
    const waiting = queuedWorkouts(personId, queued, ends, [...(history || []), ...landed.map((s) => s.session)]);
    const wanted =
      exerciseId != null ? [resolveExerciseId(exerciseId)] : [...new Set([...landed, ...waiting].map((s) => resolveExerciseId(s.exerciseId)))];
    const ids = new Set();
    const withThem = wanted.reduce((held, exercise) => {
      const isHere = (s) => resolveExerciseId(s.exerciseId) === exercise;
      const row = exercises?.find((e) => resolveExerciseId(e.id) === exercise);
      const inHistory = setsHeld(history, exercise);
      const savedHere = landed.filter(isHere);
      const unsaved = waiting.filter(isHere).map((s) => (isAssistedLoad(row?.loadType) ? { ...s, set: { ...s.set, assisted: true } } : s));
      const missing = savedHere
        .filter((s) => {
          // Confirmed after History was fetched doesn't mean missing from it: a save whose answer was lost
          // is in History before a retry confirms it here. History's sets carry no id, so each saved set
          // claims one that reads the same.
          return !inHistory.claim(s) && (setConfirmedAt(s.tempId) ?? -Infinity) > fetchedAt;
        })
        // One still queued can be in History too, its save's answer lost: claimed after the saved ones.
        .concat(unsaved.filter((s) => !inHistory.claim(s)))
        .filter((s) => s.session.id !== exceptSessionId)
        .filter((s) => !deletes.some(isFor(s)))
        .map((s) => {
          // The latest one. (Not findLast, which iOS has only since 15.4; the app supports 15.0.)
          const its = edits.filter(isFor(s));
          const edit = its[its.length - 1];
          if (!edit) return s;
          const { weight, reps, durationSeconds, distance, distanceUnit } = edit;
          // No distance on the edit leaves the set's own, as the server does.
          const went = distance != null ? { distance: distance || null, distanceUnit: distance ? distanceUnit : null } : {};
          // Nor does one that says nothing of a warm-up take the mark off.
          const warmup = its.filter((e) => e.warmup != null).pop()?.warmup ?? s.set.warmup;
          return { ...s, set: { ...s.set, weight, reps, durationSeconds, ...went, warmup } };
        });
      for (const s of missing) if (waiting.some((w) => w.tempId === s.tempId)) ids.add(s.session.id);
      return historyWithSavedSets(held, exercise, missing, row?.name);
    }, history);
    return { merged: withThem, waitingIds: ids };
  }, [personId, history, updatedAt, saved, queued, ends, exercises, edits, deletes, exerciseId, exceptSessionId]);

  return { history, historyWithSaved: merged, waitingIds, loading };
}
