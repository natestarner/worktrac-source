import { useMemo } from 'react';
import { useMutationState, useQuery } from '@tanstack/react-query';
import { listBodyWeights } from '../api/bodyWeights';
import { queryKeys } from '../api/queryKeys';
import { withWrites } from '../utils/bodyWeight';
import { byEnqueueOrder } from '../lib/outboxSequence';
import { SAVE_BODY_WEIGHT_MUTATION_KEY } from '../lib/queryClient';

// One person's weights, newest first, with whatever is still waiting to sync done to them.
// `unavailable`: never held on this device, and it can't be asked for now.
export function useBodyWeights(personId, { enabled = true } = {}) {
  const { data, isPaused, isError, dataUpdatedAt } = useQuery({
    queryKey: queryKeys.bodyWeights(personId),
    queryFn: () => listBodyWeights(personId),
    enabled: enabled && personId != null,
  });
  const queued = useMutationState({
    filters: {
      mutationKey: SAVE_BODY_WEIGHT_MUTATION_KEY,
      predicate: (m) => m.state.status !== 'success' && String(m.state.variables?.personId) === String(personId),
    },
    select: (m) => m,
  });
  const writes = useMemo(() => [...queued].sort(byEnqueueOrder).map((m) => m.state.variables), [queued]);
  const entries = useMemo(() => withWrites(data ?? [], writes), [data, writes]);
  const held = data !== undefined;
  return { entries, loading: !held && !isPaused && !isError, unavailable: !held && (isPaused || isError), updatedAt: dataUpdatedAt };
}
