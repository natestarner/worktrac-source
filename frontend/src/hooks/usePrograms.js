import { useCallback, useMemo } from 'react';
import { useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { listPrograms } from '../api/programs';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from '../context/AuthContext';
import { queuedEntriesOf, withQueued } from '../lib/programEntries';
import { refreshLists } from '../lib/refreshLists';
import { EARLY_ACCESS, hasEarlyAccess } from '../utils/earlyAccess';
import { activeProgram } from '../utils/programPlan';
import { refreshRoutineLists } from './useRoutines';

const NO_PROGRAMS = [];

// Every list, for refreshRoutineLists' reason: a program can be the family's. Its routines come with the
// routines, and saving one can make or remove some.
export function refreshProgramLists(queryClient) {
  const queryKey = queryKeys.programsForEveryone();
  return Promise.all([
    refreshLists(queryClient, queryKey),
    refreshRoutineLists(queryClient),
  ]);
}

// A program deleted, or saved without one of its routines, leaves what was done there counted on the routine on the
// list, in every copy of History (RoutineRunRepository.handBack).
export const refreshWhatWasDone = (queryClient) => queryClient.invalidateQueries({ queryKey: queryKeys.historyForEveryone() });

// A program the server just saved, on this person's list at once: the page it opens must not wait for a refetch,
// which on a bad connection may not come.
export async function holdProgram(queryClient, personId, program) {
  const queryKey = queryKeys.programs(personId);
  await queryClient.cancelQueries({ queryKey }); // one in flight would put the list back as it was
  queryClient.setQueryData(queryKey, (held = []) =>
    held.some((p) => p.id === program.id) ? held.map((p) => (p.id === program.id ? program : p)) : [program, ...held],
  );
  refreshProgramLists(queryClient);
  refreshWhatWasDone(queryClient);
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
  const queued = useMutationState({ filters: queuedEntriesOf(personId), select: (m) => m });
  const programs = useMemo(() => withQueued(query.data ?? NO_PROGRAMS, queued), [query.data, queued]);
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
