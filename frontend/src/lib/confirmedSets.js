// When the server confirmed each logged set, by its tempId -- the hand-off between "still queued"
// and "in History" for the PRs board and Trends (hooks/useStatsFromHistory.js).
//
// A set leaves the queue the moment its save succeeds, but History only holds it once the refresh
// that save triggers lands. Without this, a set was in neither for that round trip and a record set
// blinked off the board. useSessionEntries' `confirmedAfter` keeps a confirmed set folded in until
// History has been fetched after its confirmation: LOG_SET's onSettled records the time here and
// then calls refreshHistory, which cancels every older History fetch -- so the first History to
// land after the confirmation is one that holds the set.
//
// In memory only, deliberately. After a reload the mutation that carried the set is gone too, and
// History is refreshed at boot; there is nothing left to hand off.

const confirmedAt = new Map();

// How long a saved set can wait for a History that holds it: History can fail to refresh for a whole
// workout on a weak signal, and "Last time" is read hours later. The writes themselves are kept as long
// (queryClient.js), since one without the other answers nothing.
export const KEEP_SAVED_WRITES_MS = 24 * 60 * 60 * 1000;

export function markSetConfirmed(tempId, now = Date.now()) {
  if (!tempId) return;
  confirmedAt.set(String(tempId), now);
  for (const [id, at] of confirmedAt) if (now - at > KEEP_SAVED_WRITES_MS) confirmedAt.delete(id);
}

// The same hand-off for a delete: History still holds the set until the refresh its delete triggers lands
// (hooks/useLastExercise.js).
export const markSetDeleted = (setId, now) => markSetConfirmed(`deleted:${setId}`, now);
export const setDeletedAt = (setId) => setConfirmedAt(`deleted:${setId}`);

export function setConfirmedAt(tempId) {
  return tempId ? confirmedAt.get(String(tempId)) ?? null : null;
}
