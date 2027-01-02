import { useMemo } from 'react';
import { useHistoryWithSavedSets } from './useHistoryWithSavedSets';

const NONE = [];

// A person's finished workouts that are only on this device, newest first, as History's own rows ({ id, startedAt,
// entries }); with `exerciseId`, only that exercise's sets in them. For the pages that would otherwise say nothing was
// logged (WaitingWorkouts.jsx). The workout in progress isn't one: Log shows it, and the stats already count it.
//
// Also one that is simply on its way: on a slow connection these pages said "No workouts logged yet" right after the
// first one (2.7's end user test, SAV-F11). Only for a page with nothing else to show, so nothing flashes on one that has.
export function useWaitingWorkouts(personId, exerciseId = null) {
  const { historyWithSaved, waitingIds } = useHistoryWithSavedSets(personId, exerciseId, null);
  return useMemo(() => {
    if (waitingIds.size === 0) return NONE;
    return historyWithSaved
      .filter((s) => waitingIds.has(s.id))
      .map((s) => (exerciseId == null ? s : { ...s, entries: s.entries.filter((e) => e.exerciseId === exerciseId) }));
  }, [historyWithSaved, waitingIds, exerciseId]);
}
