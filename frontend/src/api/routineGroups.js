import { apiClient } from './client';

// Following a family routine on your own phone (phase 6). The starter's phone publishes the run; each
// phone following it checks in. All online-only: lib/groupRunSync.js polls them, and a request that
// fails is simply tried again on the next poll (nothing is queued; each one replaces the last).

const path = (key) => `/api/routine-groups/${encodeURIComponent(key)}`;

// The group as it is now: { groupKey, routineId, routineName, starterName, version, status, state
// (the starter's snapshot, a JSON string), serverNow, startedAt, starterSeenAt, endedAt, members }.
// 404 when there is no such group in this household (never started, or long gone).
export function getRoutineGroup(key) {
  return apiClient.get(path(key));
}

// The starter's phone: { personId, routineId, routineName, version, status, state, invite }.
export function publishRoutineGroup(key, body) {
  return apiClient.put(path(key), body);
}

// A following phone: { personId, seg, state: 'following' | 'own' | 'left', finished? } (finished: true
// beside 'left' when it ran the routine to the end on its own, V151).
export function checkInRoutineGroup(key, body) {
  return apiClient.post(`${path(key)}/check-in`, body);
}

// Family routines running now that this login could join: [{ groupKey, routineId, routineName,
// starterName, startedAt, startedByYou }].
export function listLiveRoutineGroups() {
  return apiClient.get('/api/routine-groups/live');
}
