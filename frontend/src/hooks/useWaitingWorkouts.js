import { useMemo } from 'react';
import { useHistoryWithSavedSets } from './useHistoryWithSavedSets';
import { useOutboxCount } from './useOutboxCount';

const NONE = [];

// A person's finished workouts that are only on this device, newest first, as History's own rows ({ id, startedAt,
// entries }); with `exerciseId`, only that exercise's sets in them. For the pages that would otherwise say nothing was
// logged (WaitingWorkouts.jsx). The workout in progress isn't one: Log shows it, and the stats already count it.
//
// None while the outbox has nothing to show, so a save that is simply on its way online never flashes here
// (useOutboxCount.js#queuedForDisplay). The queue's own state, not a connectivity branch.
export function useWaitingWorkouts(personId, exerciseId = null) {
  const { historyWithSaved, waitingIds } = useHistoryWithSavedSets(personId, exerciseId, null);
  const queued = useOutboxCount() > 0;
  return useMemo(() => {
    if (!queued || waitingIds.size === 0) return NONE;
    return historyWithSaved
      .filter((s) => waitingIds.has(s.id))
      .map((s) => (exerciseId == null ? s : { ...s, entries: s.entries.filter((e) => e.exerciseId === exerciseId) }));
  }, [queued, historyWithSaved, waitingIds, exerciseId]);
}
