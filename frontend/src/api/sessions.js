import { apiClient } from './client';
import { applyHistorySync, auditFor, findDrift, fingerprintsOf, heldForSync } from '../lib/historySync';

export function getLiveSession(personId) {
  return apiClient.get(`/api/people/${personId}/sessions/live`);
}

// `endedAt` is when End was tapped, so a workout ended with no signal is not stretched to whenever
// the queued end reaches the server (WorkoutSessionService#endWorkout keeps it between the start and
// now). A queued end persisted by an older build has none, and ends at the time it arrives.
export function endWorkout(personId, endedAt) {
  return apiClient.post(`/api/people/${personId}/sessions/live/end`, endedAt ? { endedAt } : undefined);
}

// Start the live workout now (phase 5: a timed routine starting). Opens one, or joins the workout
// already open, and ties the routine run to it so its sets are saved there even if the review is
// saved days later (WorkoutSessionService#sessionForRoutineSet). Idempotent: a replay finds the run
// and returns the same workout. `startedAt` is the tap, so a start queued with no signal opens the
// workout at the time it began, and `timeZone` is where the device was then (V205).
export function startWorkout(personId, { startedAt, routineRun, timeZone }) {
  return apiClient.post(`/api/people/${personId}/sessions/live/start`, { startedAt, routineRun, ...(timeZone ? { timeZone } : {}) });
}

// `timeZone` is the zone the date and time were typed in.
export function createPastSession(personId, startedAt, timeZone) {
  return apiClient.post(`/api/people/${personId}/sessions`, { startedAt, ...(timeZone ? { timeZone } : {}) });
}

// A past workout's times, from its Date and time sheet: `{ startedAt }` moves the whole workout (its
// end and length move with it), `{ endedAt }` changes only when it ended. Online-only, like logging a
// past workout (PastSessionTimes.jsx). The server refuses an end before the start, in the future or
// more than 24 hours after it, with a message written for the person.
export function editSession(sessionId, { startedAt, endedAt }) {
  return apiClient.patch(`/api/sessions/${sessionId}`, { startedAt, endedAt });
}

// Deletes a finished workout and everything logged in it (PastWorkoutHeader). Online-only.
export function deleteSession(sessionId) {
  return apiClient.delete(`/api/sessions/${sessionId}`);
}

// A person's history, synced a month at a time (lib/historySync.js): the months already cached are
// sent with their fingerprints, and only the ones that changed come back. After a reload, a warm, or
// a write to another month, that is usually nothing at all.
//
// `readCached` returns what the history query currently holds -- the months to send. Every caller
// passes it (useHistory, offlineCacheWarm, the ended-workout prefetch, AppSettingsTab); one that
// didn't would still be correct, just always a full download.
//
// Resolves to the synced shape, never the flat list: read it through flattenHistory.
//
// Not a connectivity branch: the sync fails exactly like any other read, through api/client.js, in
// every mode, and a failed sync leaves the cached months in place.
// `scope` ({ sessions, at }) narrows the sync to the workouts a write on this device just touched --
// see historyScopeFor in lib/queryClient.js. Sent only when something is held: a device that holds
// nothing always gets everything.
//
// Every ORDINARY sync also carries the rolling check (`audit`, lib/historySync.js#auditFor): the
// month re-read longest ago comes back in full, and a month whose fingerprint matched while its
// content did not is reported (the production canary). A server that predates the check ignores it.
//
// `full` is the re-download the person asked for (lib/historyReload.js): nothing is offered, so every
// month comes back and replaces what the device held -- and every one of them goes past the canary.
export async function getHistory(personId, { readCached, scope, full = false } = {}) {
  const cached = readCached?.();
  const trusted = heldForSync(cached);
  const held = full ? null : trusted;
  const body = { have: fingerprintsOf(held) };
  if (held && scope?.sessions?.length) {
    body.sessions = scope.sessions;
    body.at = scope.at ?? [];
  } else if (held) {
    const audit = auditFor(held);
    if (audit.length) body.audit = audit;
  }
  const reply = await apiClient.post(`/api/people/${personId}/history/sync`, body);
  const drifted = full ? findDrift(trusted, reply.changed) : findDrift(held, reply.audited);
  if (drifted.length > 0) reportHistoryDrift(personId, drifted);
  return applyHistorySync(held, reply);
}

// Best-effort and never awaited: a diagnostic, not a person's write, so it has no outbox behind it
// and a failure to send it must never fail -- or delay -- the sync that found it.
function reportHistoryDrift(personId, months) {
  apiClient.post(`/api/people/${personId}/history/drift`, { months }).catch(() => {});
}

// How much of this person's history the Free-tier window is hiding right now:
// `{ windowStart, hiddenSessions, earliestHiddenAt }`. The SERVER answers this -- the client knows
// the plan but deliberately not the window, so there is never a second copy of the 90 days to drift
// from the clamp it describes. See HistoryWindowNotice.jsx.
export function getHistoryWindow(personId) {
  return apiClient.get(`/api/people/${personId}/history-window`);
}
