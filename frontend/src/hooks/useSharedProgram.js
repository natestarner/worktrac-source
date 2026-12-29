import { getSharedProgram } from '../api/shared';
import { queryKeys } from '../api/queryKeys';
import { useSharedLink } from './useSharedLink';

// A shared program by its link's code: `program`, and why there isn't one (useSharedLink).
export function useSharedProgram(code) {
  const { shared, ...link } = useSharedLink({
    code,
    queryKey: queryKeys.sharedProgram(code),
    queryFn: () => getSharedProgram(code),
  });
  return { program: shared, ...link };
}
