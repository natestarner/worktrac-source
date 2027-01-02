import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshRoutineLists, useRoutines } from './useRoutines';
import { listRoutines } from '../api/routines';
import { queryKeys } from '../api/queryKeys';

vi.mock('../api/routines', () => ({ listRoutines: vi.fn() }));

const FAMILY_NIGHT = { id: 4, name: 'Family Night', family: true, exercises: [] };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

beforeEach(() => vi.clearAllMocks());

describe('useRoutines', () => {
  // A family routine is on everyone's list, and "Who's doing this?" starts it for people whose
  // screens may not open until the signal has gone. A save that refreshed only the person on screen
  // left everyone else's held list without the routine, so their routine card had nothing to show.
  it("refreshes every person's held list after a change, not only the one on screen", async () => {
    const { client, wrapper } = setup();
    // Sam's list, held from an earlier warm (offlineCacheWarm prefetches it), and unobserved.
    listRoutines.mockResolvedValueOnce([]);
    await client.prefetchQuery({ queryKey: queryKeys.routines(8), queryFn: () => listRoutines(8) });
    listRoutines.mockImplementation(async () => [FAMILY_NIGHT]);

    const { result } = renderHook(() => useRoutines(7), { wrapper });
    await waitFor(() => expect(result.current.routines).toEqual([FAMILY_NIGHT]));
    listRoutines.mockClear();

    await act(() => result.current.refetch());

    expect(listRoutines.mock.calls.map(([personId]) => personId).sort()).toEqual([7, 8]);
    expect(client.getQueryData(queryKeys.routines(8))).toEqual([FAMILY_NIGHT]);
  });
});

// Loop 1's two lower retries (Duet loop 2, fold-in c): a routine saved straight after sign-up, while
// the person's list was still on its FIRST load, stayed off the list for a minute. TanStack joins a
// first load in flight instead of refetching, so the load's answer from before the save stood as
// fresh. refreshRoutineLists cancels, then invalidates, as refreshHistory does.
describe('refreshRoutineLists', () => {
  it('replaces a first load still in flight from before the save, even when that load finishes last', async () => {
    const { client, wrapper } = setup();
    let finishStale;
    listRoutines.mockImplementationOnce(() => new Promise((resolve) => { finishStale = () => resolve([]); }));
    const SAVED = { id: 9, name: 'Saved', exercises: [] };
    listRoutines.mockResolvedValue([SAVED]);

    const { result } = renderHook(() => useRoutines(7), { wrapper });
    await waitFor(() => expect(listRoutines).toHaveBeenCalledTimes(1));

    // The save lands and refreshes the lists while the first load is still out.
    const refreshed = refreshRoutineLists(client);
    finishStale();
    await act(() => refreshed);

    await waitFor(() => expect(result.current.routines).toEqual([SAVED]));
    expect(client.getQueryData(queryKeys.routines(7))).toEqual([SAVED]);
  });
});

// Edit, Save, Edit again within half a second opened the routine from before the save, and saving that put the
// old steps back (2.5's last full run).
describe('a routine just saved', () => {
  const HELD = { id: 4, name: 'Push', timesDone: 6, lastRunKey: 'k', exercises: [{ id: 1, exerciseId: 11 }] };
  // The server's answer to a save leaves the count out (RoutineService#single).
  const SAVED = { id: 4, name: 'Push', timesDone: 0, lastRunKey: null, exercises: [{ id: 1, exerciseId: 11 }, { id: 2, exerciseId: 12 }] };

  async function save(routine) {
    const { client, wrapper } = setup();
    listRoutines.mockResolvedValueOnce([{ id: 3, name: 'Legs', exercises: [] }, HELD]);
    const { result } = renderHook(() => useRoutines(7), { wrapper });
    await waitFor(() => expect(result.current.routines).toHaveLength(2));
    listRoutines.mockImplementation(() => new Promise(() => {})); // the lists are still being fetched again
    await act(async () => { result.current.refetch(routine); });
    return { result, client };
  }

  it('is listed as saved at once, before the list has been fetched again, keeping how often it was done', async () => {
    const { result } = await save(SAVED);
    await waitFor(() => expect(result.current.routines.map((r) => r.id)).toEqual([3, 4]));
    expect(result.current.routines[1]).toMatchObject({ timesDone: 6, lastRunKey: 'k' });
    expect(result.current.routines[1].exercises).toHaveLength(2);
  });

  it('has its new steps in everybody else\u2019s list at once too, with what is their own kept', async () => {
    const theirs = { targetReps: 5, ownTarget: true, chosen: { exerciseId: 20 } };
    const family = (exercises) => ({ ...HELD, family: true, exercises });
    const { client, wrapper } = setup();
    client.setQueryData(queryKeys.routines(8), [family([{ id: 1, exerciseId: 11, ...theirs }, { id: 2, exerciseId: 12, ...theirs }])]);
    client.setQueryData(queryKeys.routines(9), [{ id: 3, name: 'Legs', exercises: [] }]);
    listRoutines.mockResolvedValueOnce([HELD]);
    const { result } = renderHook(() => useRoutines(7), { wrapper });
    await waitFor(() => expect(result.current.routines).toHaveLength(1));
    listRoutines.mockImplementation(() => new Promise(() => {}));

    // The first step stays; the second is replaced, which is a new step.
    const own = { targetReps: 12, ownTarget: true, chosen: null };
    await act(async () => { result.current.refetch(family([{ id: 1, exerciseId: 11, ...own }, { id: 6, exerciseId: 13, ...own }])); });

    const [routine] = client.getQueryData(queryKeys.routines(8));
    expect(routine).toMatchObject({ timesDone: 6, exercises: [{ id: 1, exerciseId: 11, ...theirs }, { id: 6, exerciseId: 13, targetReps: null, ownTarget: false, chosen: null }] });
    expect(client.getQueryData(queryKeys.routines(9)).map((r) => r.id)).toEqual([3]);
  });

  it('is on top of the list at once when it is new', async () => {
    const { result } = await save({ id: 9, name: 'New one', exercises: [] });
    await waitFor(() => expect(result.current.routines.map((r) => r.id)).toEqual([9, 3, 4]));
  });
});
