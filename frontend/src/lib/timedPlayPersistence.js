// The timed routine player's run (phase 4), and the unsaved review it becomes (phase 5): kept on the
// device, in localStorage, written SYNCHRONOUSLY on every change.
//
// Synchronous for the reason appStatePersistence.js gives (frontend-core.md, "State that must
// survive a teardown"): the reloads that matter arrive with no warning -- iOS killing a backgrounded
// app, `swUpdate.js`'s forced reload after a deploy -- and an async store cannot promise the write
// landed first. A run is a few KB of JSON at most (its steps and each person's results).
//
// Its own key rather than a field of the app-state slice: the run belongs to the device and the
// group playing it, not to one person's slice, and timed routines keep their own code (the plan's
// "Keeping new work away from what already works"). Keyed by (account, LOGIN), like every persisted
// store here, so a second member signing in on the same device never sees the first one's run.
//
// Device-only on purpose (decided Dec 4): a lost or reset phone loses an unsaved review. Nothing in it
// has reached the server -- the review is where sets are made.

import { isUsableRun } from '../utils/timedPlay';

const KEY_PREFIX = 'worktrac-timedplay-';

function keyFor(accountId, userId) {
  return `${KEY_PREFIX}${accountId}:${userId ?? ''}`;
}

// The run kept for this login, or null. A damaged value, or one from a shape this build doesn't
// know, reads as none.
export function loadTimedRun(accountId, userId) {
  if (accountId == null) return null;
  try {
    const raw = localStorage.getItem(keyFor(accountId, userId));
    if (!raw) return null;
    const run = JSON.parse(raw);
    return isUsableRun(run) ? run : null;
  } catch {
    return null;
  }
}

// Synchronous. A null run clears the key.
export function saveTimedRun(accountId, userId, run) {
  if (accountId == null) return false;
  try {
    if (run == null) localStorage.removeItem(keyFor(accountId, userId));
    else localStorage.setItem(keyFor(accountId, userId), JSON.stringify(run));
    return true;
  } catch {
    // Private mode or quota: the run plays on in memory, and only a reload loses it.
    return false;
  }
}
