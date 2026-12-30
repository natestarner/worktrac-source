// The writes waiting on this device for one login, read straight from its storage (outboxPersistence.js).
import { dehydrate } from '@tanstack/react-query';
import { entries, set } from 'idb-keyval';
import { byEnqueueOrder } from '../lib/outboxSequence';

export async function savedWrites({ accountId, userId }) {
  const all = await entries();
  return all
    .filter(([key]) => String(key).startsWith(`worktrac-write:${accountId}:${userId ?? ''}:`))
    .map(([, write]) => write)
    .sort(byEnqueueOrder);
}

// What a build up to 2.5 left behind: the whole queue as one list, under the key it used.
export const leaveOlderList = (client, key) => set(key, dehydrate(client, {
  shouldDehydrateQuery: () => false,
  shouldDehydrateMutation: () => true,
}));
