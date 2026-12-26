import { useQuery } from '@tanstack/react-query';
import { getRoutineReport } from '../api/routines';
import { queryKeys } from '../api/queryKeys';

// Who else has a routine (a trainer's clients, the family) and when each last did it. Only the server knows, since this
// device holds one person's History, so it is an online read, kept for offline once it has answered. `unavailable` is
// the read's own state, never useOnlineStatus (resilience.md's register).
export function useWhoHasIt(personId, routineId, { enabled }) {
  const query = useQuery({
    queryKey: queryKeys.routineReport(personId, routineId),
    queryFn: () => getRoutineReport(personId, routineId),
    enabled: enabled && !!personId,
    // Read again every time it opens, over the copy on screen: a client may have trained, or been given
    // this routine, on another device since (Duet, 2026-12-25).
    refetchOnMount: 'always',
    // A routine that is gone (deleted, or another person's) answers 404; asking again won't change it.
    retry: (count, error) => error?.status !== 404 && count < 3,
  });
  return {
    // Absent from an older server.
    others: query.data?.others ?? [],
    unavailable: query.data === undefined && (query.isPaused || (query.isError && query.error?.status !== 404)),
  };
}
