// "Warm-up? Tap its number", beside a workout's sets until somebody has done it once.
//
// Keyed by account and kept on the device, like lib/householdAsk.js: on a new device it shows until the next
// tap, which costs nothing. Storage that can't be read or written means the hint stays, never a throw.
const KEY_PREFIX = 'huddle-warmup-used-';

export function hasUsedWarmups(accountId) {
  if (accountId == null) return false;
  try {
    return localStorage.getItem(`${KEY_PREFIX}${accountId}`) === '1';
  } catch {
    return false;
  }
}

export function noteWarmupUsed(accountId) {
  if (accountId == null) return;
  try {
    localStorage.setItem(`${KEY_PREFIX}${accountId}`, '1');
  } catch {
    // The hint shows again, which is all that is lost.
  }
}
