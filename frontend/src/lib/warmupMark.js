import { EDIT_SET_MUTATION_KEY, dispatchDurableWrite } from './queryClient';
import { numbersOf, patchPendingLogSetDisplay, patchSessionSets } from './offlineSetEdits';

// Marks a logged set as a warm-up, or takes the mark off: an edit of the set like any other (EditSetModal), so it
// shows at once, waits its turn behind the set's own save and reaches the server in every connectivity mode.
//
// The numbers go along because the server needs them on every edit. They are the set's own, unchanged.
export function markWarmup(queryClient, set, warmup, { personId, sessionId, exerciseId, exerciseName }) {
  if (sessionId) {
    patchSessionSets(queryClient, sessionId, exerciseId, (rows) =>
      // By tempId too: the save can land between the row being drawn and the tap on it.
      rows.map((s) => (s.id === set.id || (s.tempId != null && s.tempId === set.id) ? { ...s, warmup } : s)));
  }
  if (set.optimistic) patchPendingLogSetDisplay(queryClient, set.id, { warmup });
  dispatchDurableWrite(queryClient, EDIT_SET_MUTATION_KEY, {
    setId: set.id,
    weight: set.weight,
    reps: set.reps,
    durationSeconds: set.durationSeconds ?? null,
    warmup,
    before: numbersOf(set),
    personId,
    sessionId,
    exerciseId,
    exerciseName,
  });
}
