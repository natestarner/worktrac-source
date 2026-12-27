import { useCallback, useMemo } from 'react';
import { useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { listPrograms } from '../api/programs';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from '../context/AuthContext';
import { byEnqueueOrder } from '../lib/outboxSequence';
import { PROGRAM_ENTRY_MUTATION_KEY } from '../lib/queryClient';
import { EARLY_ACCESS, hasEarlyAccess } from '../utils/earlyAccess';
import { activeProgram, withQueuedEntries } from '../utils/programPlan';
import { refreshRoutineLists } from './useRoutines';

const NO_PROGRAMS = [];

// Every list, for refreshRoutineLists' reason: a program can be the family's. Its routines come with the
// routines, and saving one can make or remove some.
export function refreshProgramLists(queryClient) {
  const queryKey = queryKeys.programsForEveryone();
  return Promise.all([
    queryClient.cancelQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey, refetchType: 'all' })),
    refreshRoutineLists(queryClient),
  ]);
}

// A program the server just saved, on this person's list at once: the page it opens must not wait for a refetch,
// which on a bad connection may not come.
export async function holdProgram(queryClient, personId, program) {
  const queryKey = queryKeys.programs(personId);
  await queryClient.cancelQueries({ queryKey }); // one in flight would put the list back as it was
  queryClient.setQueryData(queryKey, (held = []) =>
    held.some((p) => p.id === program.id) ? held.map((p) => (p.id === program.id ? program : p)) : [program, ...held],
  );
  refreshProgramLists(queryClient);
}

// One person's programs, newest first, with whatever they did that is still waiting to sync. `active` is the one
// they are doing, or null. `unavailable`: never held on this device, and it can't be asked for now.
export function usePrograms(personId) {
  const { account } = useAuth();
  const allowed = hasEarlyAccess(account, EARLY_ACCESS.PROGRAMS);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.programs(personId),
    queryFn: () => listPrograms(personId),
    enabled: allowed && !!personId,
  });
  const queued = useMutationState({
    filters: {
      mutationKey: PROGRAM_ENTRY_MUTATION_KEY,
      predicate: (m) => m.state.status !== 'success' && String(m.state.variables?.personId) === String(personId),
    },
    select: (m) => m,
  });
  const programs = useMemo(() => {
    const held = query.data ?? NO_PROGRAMS;
    if (queued.length === 0) return held;
    const writes = [...queued].sort(byEnqueueOrder).map((m) => m.state.variables);
    return held.map((p) => (p.mine ? { ...p, mine: { ...p.mine, entries: withQueuedEntries(p.mine.entries, writes.filter((w) => w.programId === p.id)) } } : p));
  }, [query.data, queued]);
  const active = useMemo(() => activeProgram(programs), [programs]);
  const refetch = useCallback(() => refreshProgramLists(queryClient), [queryClient]);
  return {
    allowed,
    programs,
    active,
    loading: query.isLoading,
    unavailable: query.data === undefined && (query.isPaused || query.isError),
    isFetching: query.isFetching,
    updatedAt: query.dataUpdatedAt,
    refetch,
  };
}
