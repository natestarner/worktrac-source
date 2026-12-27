import { isCreateInEndedWorkout } from './endedSessions';
import { queryKeys } from '../api/queryKeys';

const same = (a, b) => a != null && b != null && String(a) === String(b);

// Whether a set still queued belongs to the workout on screen: the past one being edited (`sessionId`),
// or the one in progress (`sessionId` null). `vars` is its LOG_SET write's variables.
//
// Every list that folds queued sets in asks this. The editor used to take them all, so a set logged
// today with no signal stood in whichever past workout was opened, with a trash beside it that would
// have deleted it from today (regression, 2026-12-26).
//
// `liveSessionId` is the live workout's id once the server has given it one. That workout can be opened
// in the editor too, and is then both.
export function isQueuedSetOf(client, vars, { personId, sessionId = null, liveSessionId = null }) {
  if (!vars) return false;
  // Logged into a named workout by the editor.
  if (vars.mode === 'session') return same(vars.sessionId, sessionId ?? liveSessionId);
  // Logged live: in the workout in progress, unless that one has been ended since.
  const ended = isCreateInEndedWorkout(personId, vars.tempId);
  if (sessionId == null || same(sessionId, liveSessionId)) return !ended;
  // Ended, and still waiting. The write names no workout, but logging it put its row in that workout's own
  // list (ExerciseDetail's onMutate) if the server had already given it an id. Without one it can't be
  // opened in the editor.
  if (!ended) return false;
  const rows = client.getQueryData(queryKeys.sessionSets(sessionId, vars.exerciseId));
  return Array.isArray(rows) && rows.some((s) => s.id === vars.tempId || s.tempId === vars.tempId);
}
