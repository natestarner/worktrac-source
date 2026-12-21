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
