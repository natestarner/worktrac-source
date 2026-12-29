import { useMutationState, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { resolveExerciseId } from '../lib/exerciseIdMap';
import { setDeletedAt } from '../lib/confirmedSets';
import { DELETE_SET_MUTATION_KEY, LOG_SET_MUTATION_KEY, isDeadWrite } from '../lib/queryClient';
import { isTempSetId } from '../lib/setIdMap';
import { isWorkingSet } from '../utils/formulas';
import { useExercises } from './useExercises';
import { useHistory } from './useHistory';
import { useSessionEntries } from './useSessionEntries';

const isDead = (m) =>
  isDeadWrite({
    status: m.state.status,
    errorStatus: m.state.error?.status,
    errorCode: m.state.error?.code,
    errorTerminal: m.state.error?.terminal,
  });
const sameExercise = (a, b) => String(resolveExerciseId(a)) === String(resolveExerciseId(b));

// The exercise this person logged last in the workout in progress, for the bar at the bottom of every tab
// (layout/WorkoutBar.jsx): { exerciseId, exerciseName, sets, exercise }, or null with nothing logged yet.
// `sets` is how many of it this workout has, and `exercise` its catalog row, for the picture.
//
// Read from the caches only, folded with sets that haven't synced, so it is the same with no signal.
//
// "Last" needs a time, and History has none: it lists exercises in the order they were STARTED, which is the
// wrong answer for anyone alternating two (A, B, A is on A). So, best first:
//   1. the newest set logged on this device, from its write (saved writes are kept for a day);
//   2. after a reload those are gone, so the sets lists this device has read, which are persisted and carry
//      each set's time;
//   3. an exercise with neither, such as one logged on another phone: History's order.
export function useLastExercise(personId, session) {
  const queryClient = useQueryClient();
  const { exercises } = useExercises();
  const { history, updatedAt } = useHistory(personId, { fetch: false });
  const sessionId = session?.id ?? null;
  const serverEntries = sessionId != null ? (history.find((s) => s.id === sessionId)?.entries ?? []) : [];
  const entries = useSessionEntries({
    personId,
    serverEntries,
    exercises: exercises ?? [],
    liveOnly: true,
    confirmedAfter: updatedAt ?? 0,
  });
  const logged = useMutationState({
    filters: { mutationKey: LOG_SET_MUTATION_KEY },
    select: (m) => (isDead(m) ? null : { vars: m.state.variables, savedId: m.state.data?.set?.id }),
  });
  const deleted = useMutationState({
    filters: { mutationKey: DELETE_SET_MUTATION_KEY },
    select: (m) => (isDead(m) ? null : { vars: m.state.variables, waiting: m.state.status !== 'success' }),
  }).filter((d) => d?.vars?.personId === personId);

  // A deleted set is still in History until the delete lands and History is read again. One deleted before it
  // was ever saved is already out of `entries` (useSessionEntries).
  const goneFrom = (entry, counts = () => true) =>
    deleted.filter(
      ({ vars, waiting }) =>
        counts(vars) && !isTempSetId(vars.setId) && sameExercise(vars.exerciseId, entry.exerciseId) && (waiting || setDeletedAt(vars.setId) > (updatedAt ?? 0)),
    ).length;
  // An exercise with only warm-ups so far is the last one too, with no sets to count yet.
  const done = entries
    .filter((entry) => entry.sets.length > goneFrom(entry))
    .map((entry) => ({ ...entry, count: Math.max(0, entry.sets.filter(isWorkingSet).length - goneFrom(entry, isWorkingSet)) }));
  if (done.length === 0) return null;

  const deletedIds = new Set(deleted.map((d) => d.vars.setId));
  const startedAt = Date.parse(session?.startedAt ?? '');
  let here = null;
  let hereAt = -Infinity;
  for (const write of logged) {
    const { vars, savedId } = write ?? {};
    const at = Date.parse(vars?.clientLoggedAt ?? '');
    if (vars?.personId !== personId || vars.mode === 'session' || !(at > hereAt) || at < startedAt) continue;
    if (deletedIds.has(vars.tempId) || deletedIds.has(savedId)) continue;
    const entry = done.find((e) => sameExercise(e.exerciseId, vars.exerciseId));
    if (entry) [here, hereAt] = [entry, at];
  }

  const lastTimeOf = (entry) => {
    const rows = sessionId != null ? queryClient.getQueryData(queryKeys.sessionSets(sessionId, entry.exerciseId)) : null;
    const times = (Array.isArray(rows) ? rows : []).map((s) => Date.parse(s.createdAt ?? '')).filter(Number.isFinite);
    return times.length ? Math.max(...times) : null;
  };
  let last = here;
  if (!last) {
    let lastAt = null;
    for (const entry of done) {
      const at = lastTimeOf(entry);
      if (last && at != null && lastAt != null && at < lastAt) continue;
      [last, lastAt] = [entry, at];
    }
  }
  return {
    exerciseId: last.exerciseId,
    exerciseName: last.exerciseName,
    sets: last.count,
    exercise: {
      ...((exercises ?? []).find((e) => sameExercise(e.id, last.exerciseId)) ?? { id: last.exerciseId }),
      name: last.exerciseName,
    },
  };
}
