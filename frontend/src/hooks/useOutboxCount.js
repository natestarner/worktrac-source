import { useSyncExternalStore } from 'react';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { OUTBOX_SCOPE_ID } from '../lib/outboxPersistence';
import { isDeadMutation, isUnsyncedWrite } from '../lib/queryClient';

// How many writes are currently queued/struggling in the durable outbox. Drives the "N changes
// waiting to sync" reassurance in the offline banner and the logout data-loss guard, and stays live
// via the mutation cache so it updates the instant a write queues, retries, or drains.
//
// Counts paused (offline), terminally errored, or already-retried-at-least-once writes -- but NOT a
// brand-new online first attempt (pending, not paused, failureCount 0), so a normal fast successful
// log-set doesn't flash the banner for the ~100ms it's in flight. That write is still fully durable
// either way (see outboxPersistence.js) -- this filter only affects what's SHOWN, not what's safe.
//
// Nor a write that is only WAITING ITS TURN behind a healthy write in flight (#688). Every durable
// write shares one serial scope, and TanStack marks a write queued behind another `isPaused` -- the
// same flag a write paused by no network carries (`!retryer.canStart()`). So any two writes sent
// together online (ending a routine and its workout; starting a timed routine, which starts each
// person's workout) flashed "Syncing... 1 change waiting" and then "All caught up." Online, the
// head is in flight on its first attempt, so the ones behind it are just next in line: 0. Offline
// or pinned nothing is in flight (the head is paused too), so they all count as before; and once
// anything struggles (an error, a failed attempt) everything counts as before.
//
// Mutation state only, never useOnlineStatus: not a connectivity branch. Under lie-fi the head's
// first attempt can sit up to the 15s abort before its failureCount rises, so the ones behind it
// show that much later than they used to; the head itself never showed sooner.
export function queuedForDisplay(mutations) {
  const outbox = mutations.filter((m) => m.options.scope?.id === OUTBOX_SCOPE_ID);
  const struggling = ({ state }) => state.status === 'error' || state.failureCount > 0;
  const anyStruggling = outbox.some(struggling);
  const headInFlight =
    !anyStruggling &&
    outbox.some(({ state }) => state.status === 'pending' && !state.isPaused && state.failureCount === 0);
  return outbox.filter((m) => struggling(m) || (m.state.isPaused && !headInFlight));
}

function countQueuedWrites(queryClient) {
  return queuedForDisplay(queryClient.getMutationCache().getAll()).length;
}

export function useOutboxCount() {
  const queryClient = useQueryClient();
  return useSyncExternalStore(
    // notifyManager.schedule, not onChange directly -- see useSessionEntries.js for why.
    (onChange) => queryClient.getMutationCache().subscribe(() => notifyManager.schedule(onChange)),
    () => countQueuedWrites(queryClient),
    () => 0,
  );
}

// How many of those can never be sent (isDeadWrite): the line says so instead of "Syncing…" for good.
export function useStuckCount() {
  const queryClient = useQueryClient();
  return useSyncExternalStore(
    (onChange) => queryClient.getMutationCache().subscribe(() => notifyManager.schedule(onChange)),
    () => queuedForDisplay(queryClient.getMutationCache().getAll()).filter(isDeadMutation).length,
    () => 0,
  );
}

// Non-hook read of the DISPLAY count above.
export function getQueuedWriteCount(queryClient) {
  return countQueuedWrites(queryClient);
}

// "Would anything be destroyed if this device's outbox were thrown away right now?" -- the SAFETY
// counterpart to countQueuedWrites, and deliberately a DIFFERENT question from it.
//
// countQueuedWrites answers "what should I show the user", and to keep the banner from flashing on
// every fast online write it excludes a brand-new first attempt that is still in flight. That is
// correct for a banner and wrong for a destructive action: a write on the wire has not reached the
// server yet, and `logout()` clears both the in-memory outbox and its persisted copy, so if that
// request fails there is nothing left to retry from. The window is narrow -- the shared serial
// scope means at most one write is ever in flight, so this is only the LAST write of a drain --
// but AuthContext's logout comment states outright that UserMenu "warns first when the outbox is
// non-empty, so this is a confirmed choice, not silent data loss", and that invariant only holds
// if the predicate behind the warning is this one.
//
// isUnsyncedWrite is the app-wide answer to "has this write NOT reached the server yet?" (see
// .claude/rules/resilience.md's mechanism table) -- reused here rather than re-derived, so the
// guard can never drift from what every screen means by "unsynced".
function countUnsyncedWrites(queryClient) {
  return queryClient
    .getMutationCache()
    .getAll()
    .filter(
      (m) =>
        m.options.scope?.id === OUTBOX_SCOPE_ID &&
        isUnsyncedWrite({ status: m.state.status, errorStatus: m.state.error?.status }),
    ).length;
}

// Non-hook read for the logout data-loss guard. Deliberately NOT getQueuedWriteCount -- see above.
export function getUnsyncedWriteCount(queryClient) {
  return countUnsyncedWrites(queryClient);
}

/**
 * Whether any write at all has yet to reach the server, live. The safety question above, for the iPhone's
 * native code: while something waits here, it keeps a Watch set back so the order holds.
 */
export function useOutboxPending() {
  const queryClient = useQueryClient();
  return useSyncExternalStore(
    (onChange) => queryClient.getMutationCache().subscribe(() => notifyManager.schedule(onChange)),
    () => countUnsyncedWrites(queryClient) > 0,
    () => false,
  );
}
