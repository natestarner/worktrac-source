import { getSharedRoutine } from '../api/shared';
import { queryKeys } from '../api/queryKeys';
import { useSharedLink } from './useSharedLink';

// A shared routine by its link's code (Duet loop 2): `routine`, and why there isn't one (useSharedLink).
export function useSharedRoutine(code) {
  const { shared, ...link } = useSharedLink({
    code,
    queryKey: queryKeys.sharedRoutine(code),
    queryFn: () => getSharedRoutine(code),
  });
  return { routine: shared, ...link };
}
