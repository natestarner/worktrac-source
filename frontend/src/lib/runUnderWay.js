import { queryKeys } from '../api/queryKeys';
import { isSessionEnded } from './endedSessions';
import { queryClient } from './queryClient';

// A copy of WorkoutSessionService.AUTOCLOSE: the server closes a workout nobody ended after this long.
export const AUTOCLOSE_MS = 8 * 60 * 60 * 1000;

// Whether a routine this device holds for somebody is still being done. Only End, here, lets go of one: a workout the
// server closed by itself, or that was ended on another device, leaves it behind. Without this, Start opened Monday's
// steps, ticked, on a Thursday, and a routine walked away from could never be edited again (2.7's review, 2027-01-01).
// Nothing logged in it is nothing to lose, as on the server (RoutinesInUse).
export function isRunUnderWay({ personId, startedAt, logged }) {
  if (!logged || !(Date.now() - Date.parse(startedAt) < AUTOCLOSE_MS)) return false;
  const session = queryClient.getQueryData(queryKeys.liveSession(personId));
  return session !== null && !isSessionEnded(personId, session?.id);
}
