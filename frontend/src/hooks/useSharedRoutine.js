import { useQuery } from '@tanstack/react-query';
import { getSharedRoutine } from '../api/shared';
import { queryKeys } from '../api/queryKeys';

// A shared routine by its link's code (Duet loop 2). The answer is one of:
//   routine        the routine, live (or as this device last read it: cached like any read, so a link
//                  opened once opens offline and after a reload)
//   inactive       the server said the link is off or unknown (a definitive 404): "This link isn't
//                  active", never an error
//   busy           too many opens from here (429): "try again in a minute"
//   unavailable    never read on this device and the read paused or failing: "needs a connection",
//                  never a spinner over a request that will not succeed
// Keyed on the READ's state, never on useOnlineStatus (resilience.md's register).
export function useSharedRoutine(code) {
  const query = useQuery({
    queryKey: queryKeys.sharedRoutine(code),
    queryFn: () => getSharedRoutine(code),
    enabled: !!code,
    // Checked again every time the page opens: a link stopped a moment ago should say so now, not
    // after the app-wide minute. The cached copy still shows while the check is out or failing.
    staleTime: 0,
    // A 404 or 429 is the answer, not a hiccup: asking again can't change it now.
    retry: (count, error) => !(error?.status === 404 || error?.status === 429) && count < 2,
  });
  const status = query.error?.status;
  // A link turned off since it was cached: the 404 wins over the cached copy.
  const inactive = status === 404;
  return {
    routine: inactive ? null : (query.data ?? null),
    loading: query.isLoading,
    inactive,
    busy: status === 429 && query.data === undefined,
    unavailable: query.data === undefined && !inactive && status !== 429 && (query.isPaused || query.isError),
    refetch: query.refetch,
  };
}
