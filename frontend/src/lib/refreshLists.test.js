import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { refreshLists } from './refreshLists';

it('fetches what can be fetched, looked at or not, and never waits on a list only restored from the device', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 2, staleTime: Infinity } } });
  const read = vi.fn(async () => ['new']);
  await client.fetchQuery({ queryKey: ['list', 1], queryFn: read });
  client.setQueryData(['list', 2], ['restored']);
  const started = Date.now();
  await refreshLists(client, ['list']);
  expect(Date.now() - started).toBeLessThan(500);
  expect(read).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(['list', 2])).toMatchObject({ data: ['restored'], status: 'success', isInvalidated: true });
});
