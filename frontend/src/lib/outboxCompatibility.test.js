import 'fake-indexeddb/auto';
import { clear, set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import { registerOfflineMutationDefaults } from './queryClient';
import { restoreOutbox } from './outboxPersistence';

// Every durable-write key that has EVER been persisted to an outbox, frozen as a literal on purpose.
//
// A write queued offline is stored by its mutation key and replayed by whatever handler the CURRENT
// build registers for that key (outboxPersistence.restoreOutbox -> getMutationDefaults). On the web
// a queued write meets a new build within hours of a deploy; in the App Store app it can be MONTHS,
// because the person updates when they update. So a key that is renamed or removed does not merely
// change -- every set still queued under the old name comes back with no handler and can never
// land.
//
// Deriving this list from queryClient.js would agree with any rename, which is exactly the mistake
// it exists to catch. Append to it; never edit or remove an entry. A key that is genuinely retired
// still needs a handler that can replay (or deliberately and visibly settle) what old builds queued.
// .claude/rules/api-compatibility.md has the rest of the rule.
const EVERY_SHIPPED_DURABLE_KEY = [
  ['logSet'],
  ['createExercise'],
  ['editSet'],
  ['deleteSet'],
  ['saveNote'],
  ['endWorkout'],
  ['favorite'],
  ['endRoutineRun'], // phase 1d (Dec 2026)
  ['startWorkout'], // phase 5 (Dec 2026)
  ['keepStepChoice'], // alternatives (2.5)
  ['raiseTarget'], // suggested weights (after 2.5)
  ['programEntry'], // programs (after 2.5)
];

describe('outbox compatibility across builds', () => {
  const client = new QueryClient();
  registerOfflineMutationDefaults(client);

  it.each(EVERY_SHIPPED_DURABLE_KEY.map((key) => [key[0], key]))(
    'still knows how to replay a %s queued by an older build',
    (_name, key) => {
      const defaults = client.getMutationDefaults(key);
      expect(typeof defaults.mutationFn).toBe('function');
    }
  );
});

// The same, for how a queued write is STORED: one set waiting with no signal, exactly as each build left it.
// Never edit one; add the next.
const variables = {
  mode: 'live', personId: 7, sessionId: null, exerciseId: 1, unit: 'lb', weight: 102.5, reps: 6,
  tempId: 'optimistic-1', idempotencyKey: 'key-1', clientLoggedAt: '2026-12-01T10:00:00.000Z', enqueueSeq: 12,
};
const waitingSet = {
  mutationKey: ['logSet'],
  scope: { id: 'offline-outbox' },
  state: {
    data: undefined, error: null, failureCount: 0, failureReason: null, isPaused: true, status: 'pending', submittedAt: 1796119200000, variables,
  },
};
const EVERY_SHIPPED_QUEUE = {
  'one list for the device (the first builds)': ['worktrac-outbox', { mutations: [waitingSet], queries: [] }],
  'one list for each household (before member logins)': ['worktrac-outbox:3', { mutations: [waitingSet], queries: [] }],
  'one list for each login (up to 2.5)': ['worktrac-outbox:3:9', { mutations: [waitingSet], queries: [] }],
  'one record for each write': ['worktrac-write:3:9:1796119200000-000001-a', {
    ...waitingSet, state: { ...waitingSet.state, variables: { ...variables, writeId: '1796119200000-000001-a' } },
  }],
};

it.each(Object.entries(EVERY_SHIPPED_QUEUE))('still reads a queue kept as %s', async (_name, [key, value]) => {
  await clear();
  localStorage.clear();
  onlineManager.setOnline(false);
  await set(key, value);
  const client = new QueryClient();
  registerOfflineMutationDefaults(client);
  await restoreOutbox(client, { accountId: 3, userId: 9 });
  expect(client.getMutationCache().getAll().map((m) => m.state.variables)).toEqual([expect.objectContaining(variables)]);
  onlineManager.setOnline(true);
});
