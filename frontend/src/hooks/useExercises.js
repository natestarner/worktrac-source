import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listExercises } from '../api/exercises';
import { queryKeys } from '../api/queryKeys';

// Read the exercise lists again after a write that made exercises on the server without this device
// asking for each one: adding a shared routine brings the sender's own exercises with it. Without it
// the new routine's rows had no name or picture until a reload (Duet, 2026-12-25). Cancelled first for
// the reason in useRoutines.js#refreshRoutineLists.
export function refreshExerciseLists(queryClient, personId) {
  return Promise.all(
    [queryKeys.exercises(), queryKeys.personExercises(personId)].map((queryKey) =>
      queryClient
        .cancelQueries({ queryKey })
        .then(() => queryClient.invalidateQueries({ queryKey, refetchType: 'all' })),
    ),
  );
}

// Write the server's row for one exercise into the cached catalog, in place (never building it).
//
// A catalog read already on its way was asked for BEFORE the write, so its answer still holds the old
// row, and landing last it put that back: a new exercise switched to Bodyweight went on asking for a
// weight, because the create's own refresh was still in flight (nightly, 2026-12-26). So that read is
// dropped first and asked for again, since it may carry other news.
export async function patchExerciseRow(queryClient, updated) {
  const queryKey = queryKeys.exercises();
  const reading = (queryClient.getQueryState(queryKey)?.fetchStatus ?? 'idle') !== 'idle';
  if (reading) await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, (rows) =>
    rows === undefined ? undefined : rows.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)),
  );
  if (reading) queryClient.invalidateQueries({ queryKey });
}

// The full exercise catalog. Account-shared (no personId in the key), so the Log picker and the
// Routines editor read ONE shared cache entry -- the catalog is fetched once and reused, not
// re-fetched per person or per tab. Kept fresh for a long window since the catalog rarely changes.
export function useExercises() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.exercises(),
    queryFn: listExercises,
    staleTime: 30 * 60 * 1000,
  });

  const refetch = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.exercises() }),
    [queryClient],
  );

  // `unavailable`: no library on this device and its fetch paused (offline) or failing, so it will
  // not arrive by waiting. A skeleton there is a spinner over a request that may never succeed, and
  // an empty list claims the library is empty; the search screen says it needs a connection instead
  // (resilience.md's register). Keyed on the READ's state, never on connectivity.
  const unavailable = query.data === undefined && (query.isPaused || query.isError);
  return { exercises: query.data ?? [], loading: query.isLoading, unavailable, isFetching: query.isFetching, refetch };
}
