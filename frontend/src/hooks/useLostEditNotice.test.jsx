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

const refuse = (mutationKey, error) =>
  act(async () => {
    const mutation = client.getMutationCache().build(client, { mutationKey, mutationFn: async () => { throw error; } });
    await mutation.execute({}).catch(() => {});
  });
const refusal = (code) => Object.assign(new Error('You can only change your own workouts.'), { status: 403, code });

it.each([['editSet'], ['deleteSet']])('takes a refused %s out of the queue and says so', async (kind) => {
  await refuse([kind], refusal('READ_ONLY_PERSON'));
  await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  expect(showToast).toHaveBeenCalledWith(
    'You can only change your own workouts. That change wasn’t saved.',
    expect.anything(),
  );
});

it('keeps a refused set, and any 403 that is not that refusal', async () => {
  await refuse(['logSet'], refusal('READ_ONLY_PERSON'));
  await refuse(['deleteSet'], refusal(undefined));
  await refuse(['deleteSet'], refusal('MEMBER_LOGIN_PAUSED'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(client.getMutationCache().getAll()).toHaveLength(3);
  expect(showToast).not.toHaveBeenCalled();
});
