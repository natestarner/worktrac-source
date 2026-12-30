import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { refreshLists } from '../lib/refreshLists';
import { fetchRoutines, showSavedRoutine } from '../lib/routineList';
import { routineAsDone } from '../utils/stepAlternatives';

// One array, so a memo keyed on the list is not remade by every render before it has loaded.
const NO_ROUTINES = [];

// Refresh every routine list this device holds after a routine write: CANCEL, then invalidate.
// TanStack joins a refetch to a FIRST load already in flight instead of starting a new one, so an
// invalidation that lands mid-first-load is swallowed: the load's answer, asked for before the save,
// arrives and stands as fresh for the whole staleTime (frontend-core.md, "An invalidation during a
// FIRST load is swallowed"). It is how a routine saved straight after signing up, or after adding a
// person, stayed off the list for a minute on lower (routines-first-load-unavailable and
// parity-routine-end-both, Dec 2026: both timed out waiting for the card the save had just made).
// Safe with the two optimistic writers of these lists (lib/stepChoice.js, lib/raiseTarget.js), which cancel a
// fetch in flight before they write: a cancel here goes back to what was held when the fetch began, theirs included.
// `saved` ({ personId, routine }) is the server's answer to a save, shown before the lists are fetched again.
export function refreshRoutineLists(queryClient, saved = null) {
  const queryKey = queryKeys.routinesForEveryone();
  return refreshLists(queryClient, queryKey, () => saved && showSavedRoutine(queryClient, saved.personId, saved.routine));
}

// The routines as this person DOES them: at a step where they do another exercise, that one, with their
// target for it (utils/stepAlternatives.js). `writtenStep(step)` is the step as the routine has it.
//
// `routines` is the Routines list. `everyRoutine` is that and the routines living inside their programs, which
// are on no list: anything looking for a routine BY ID (one running, one opened, one finished) reads this.
export function useRoutines(personId) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.routines(personId),
    queryFn: () => fetchRoutines(queryClient, personId),
    enabled: !!personId,
  });

  const everyRoutine = useMemo(() => (query.data ?? NO_ROUTINES).map((routine) => routineAsDone(routine)), [query.data]);
  const routines = useMemo(() => everyRoutine.filter((routine) => routine.programId == null), [everyRoutine]);

  // After a routine is saved, deleted or reordered: refresh EVERY person's list this device holds,
  // fetched now even when nobody is looking at it. A family routine is on everyone's list (phase 2a),
  // and "Who's doing this?" (2b) starts it for people whose screens may not be opened until the
  // signal has gone; refreshing only the person on screen left the others' cached lists without a
  // routine just made Family, so their routine card had nothing to show offline. Routine changes
  // are online-only and rare, and the fan-out is bounded by the lists this device holds.
  const refetch = useCallback(
    (savedRoutine = null) => refreshRoutineLists(queryClient, savedRoutine && { personId, routine: savedRoutine }),
    [queryClient, personId],
  );

  return {
    routines,
    everyRoutine,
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
    // hydrate() rather than over the network reads FALSE until a real fetch lands (also on a screen that was
    // up before it: queryClient.js#asNothingFetched). That is the
    // distinction `dataUpdatedAt` cannot make: a restored entry carries the timestamp it had on
    // disk, so it looks freshly fetched (axis D in .claude/rules/resilience.md,
    // docs/incidents/2026-08-08-restored-cache-looks-fresh.md). Anything making a DESTRUCTIVE
    // decision from this list must gate on this, not on `updatedAt` -- see LogTab.
    fetchedAfterMount: query.isFetchedAfterMount,
    refetch,
  };
}
