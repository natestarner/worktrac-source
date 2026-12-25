import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { useLostEditNotice } from './useLostEditNotice';

const showToast = vi.fn();
vi.mock('../context/UIContext', () => ({ useUI: () => ({ showToast }) }));

let client;
const settle = (mutationKey, data, variables = {}) =>
  act(() => client.getMutationCache().build(client, { mutationKey, mutationFn: async () => data }).execute(variables));

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  renderHook(() => useLostEditNotice(), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
});

it('says a change was lost because its set is gone', async () => {
  await settle(['editSet'], null, { exerciseName: 'Air Squat' });
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith(
      'That Air Squat set was deleted on another device, so your change wasn’t saved.',
      expect.anything(),
    ),
  );
  expect(showToast).toHaveBeenCalledTimes(1);
});

it('counts several lost together', async () => {
  await settle(['editSet'], null);
  await settle(['editSet'], null);
  await waitFor(() =>
    expect(showToast).toHaveBeenLastCalledWith(
      '2 changes weren’t saved. Those sets were deleted on another device.',
      expect.anything(),
    ),
  );
});

it('says nothing for a change that was saved, or a delete of a set already gone', async () => {
  await settle(['editSet'], { id: 5 });
  await settle(['deleteSet'], null);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(showToast).not.toHaveBeenCalled();
});
