import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoutines } from './useRoutines';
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
