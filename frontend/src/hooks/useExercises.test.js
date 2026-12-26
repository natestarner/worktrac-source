import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { patchExerciseRow } from './useExercises';

const KEY = queryKeys.exercises();
const row = (loadType) => ({ id: 5, name: 'Zorp Row', loadType });

describe('patchExerciseRow', () => {
  it('is not undone by a catalog read that was asked for before the write', async () => {
    const client = new QueryClient();
    client.setQueryData(KEY, [row('external'), { id: 6, name: 'Other' }]);
    let answer;
    const read = client
      .fetchQuery({ queryKey: KEY, queryFn: () => new Promise((resolve) => (answer = resolve)) })
      .catch(() => {});
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));

    const patched = patchExerciseRow(client, { id: 5, loadType: 'bodyweight' });
    answer([row('external')]);
    await patched;
    await read;

    expect(client.getQueryData(KEY)).toEqual([row('bodyweight'), { id: 6, name: 'Other' }]);
    // The dropped read may have carried other news, so it is asked for again.
    expect(client.getQueryState(KEY).isInvalidated).toBe(true);
  });

  it('costs no second read when none was on its way, and never builds the catalog', async () => {
    const client = new QueryClient();
    await patchExerciseRow(client, { id: 5, loadType: 'bodyweight' });
    expect(client.getQueryData(KEY)).toBeUndefined();

    client.setQueryData(KEY, [row('external')]);
    await patchExerciseRow(client, { id: 5, loadType: 'bodyweight' });
    expect(client.getQueryData(KEY)).toEqual([row('bodyweight')]);
    expect(client.getQueryState(KEY).isInvalidated).toBe(false);
  });
});
