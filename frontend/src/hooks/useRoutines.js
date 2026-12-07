import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listRoutines } from '../api/routines';
import { queryKeys } from '../api/queryKeys';

export function useRoutines(personId) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.routines(personId),
    queryFn: () => listRoutines(personId),
    enabled: !!personId,
  });

  // After a routine is saved, deleted or reordered: refresh EVERY person's list this device holds,
  // fetched now even when nobody is looking at it. A family routine is on everyone's list (phase 2a),
  // and "Who's doing this?" (2b) starts it for people whose screens may not be opened until the
  // signal has gone; refreshing only the person on screen left the others' cached lists without a
  // routine just made Family, so their routine card had nothing to show offline. Routine changes
  // are online-only and rare, and the fan-out is bounded by the lists this device holds.
  const refetch = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.routinesForEveryone(), refetchType: 'all' }),
    [queryClient],
  );

  return {
    routines: query.data ?? [],
    loading: query.isLoading,
    // Never held on this device, and the fetch paused (offline) or failing (lie-fi, a cold or sick
    // backend): there is no list to show, and "No routines yet" would tell somebody with routines
    // they have none. Keyed on the READ's state, never on useOnlineStatus (resilience.md's
    // register). Routines are warmed for offline, so this is only a device that never had them.
    unavailable: query.data === undefined && (query.isPaused || query.isError),
    isFetching: query.isFetching,
    updatedAt: query.dataUpdatedAt,
    // "Has a fetch actually completed since this observer mounted?" -- TanStack derives it from
    // dataUpdateCount against the observer's own initial snapshot, so a value that arrived by
    // hydrate() rather than over the network reads FALSE until a real fetch lands. That is the
    // distinction `dataUpdatedAt` cannot make: a restored entry carries the timestamp it had on
    // disk, so it looks freshly fetched (axis D in .claude/rules/resilience.md,
    // docs/incidents/2026-08-08-restored-cache-looks-fresh.md). Anything making a DESTRUCTIVE
    // decision from this list must gate on this, not on `updatedAt` -- see LogTab.
    fetchedAfterMount: query.isFetchedAfterMount,
    refetch,
  };
}
