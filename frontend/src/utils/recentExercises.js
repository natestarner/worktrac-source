// The exercises a person logged most recently, newest first, each once: the routine builder's
// Recent list. Read from History (newest-first workouts, as useHistory returns it), which is on the
// device in every connectivity mode for anyone who has logged here, so the list is the same
// offline as on. A workout's own exercises keep the order they appear in it.
//
// Not the picker's order: the Log picker is never reordered by use (log-screen.md, "The picker is
// BOUNDED but never REORDERED"), because a list that moves can't be learned. This is a separate,
// labelled list beside an A-Z one that never moves, which is the point of labelling it "Recent".
export function recentExerciseIds(history) {
  const seen = new Set();
  const ids = [];
  for (const session of history ?? []) {
    for (const entry of session?.entries ?? []) {
      if (!entry?.sets?.length || entry.exerciseId == null || seen.has(entry.exerciseId)) continue;
      seen.add(entry.exerciseId);
      ids.push(entry.exerciseId);
    }
  }
  return ids;
}
