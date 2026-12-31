import { apiClient } from './client';

// idempotencyKey lets a retried/replayed write be deduped server-side (no double-insert);
// clientLoggedAt records when the set actually happened so a delayed/queued sync keeps an honest
// created_at (and, per the rest_seconds invariants, a non-real-time replay records null rest).
//
// durationSeconds carries a hold's seconds instead of a rep count (reps is then 0). Both endpoints
// take it -- rest_seconds still keys off WHICH endpoint handled the write, never off the measure.
//
// distance and distanceUnit (V178) are cardio's second measure, sent only when there is a distance.
//
// routineRun (phase 1d) names the routine run a live set was logged in -- { key, routineId,
// routineName, startedAt, stepId } -- and is sent only when present. A past workout's sets join no
// run, so logSetIntoSession takes none.
//
// timeZone (V205) is where the device was at the tap, for a set that starts a workout. A past workout has its
// own already, so logSetIntoSession takes none.
//
// A timed routine's review (phase 5) adds three facts, each sent only when set: `elapsedSeconds` (a
// rep step's time), `clockTimed` (a Countdown's hold: the clock's time, not the person's) and
// `weightNotRecorded` (saved with no weight to use); and `repsNotRecorded` (V148: saved with no reps
// anyone knew, so its 0 is unknown, not a failed set). Older servers ignore unknown fields.
export function logLiveSet(
  personId,
  { exerciseId, weight, unit, reps, durationSeconds, distance, distanceUnit, idempotencyKey, clientLoggedAt, routineRun, elapsedSeconds, clockTimed, weightNotRecorded, repsNotRecorded, timeZone },
) {
  return apiClient.post(`/api/people/${personId}/live-sets`, {
    exerciseId,
    weight,
    reps,
    durationSeconds,
    idempotencyKey,
    clientLoggedAt,
    ...(unit ? { unit } : {}),
    ...(distance > 0 ? { distance, distanceUnit } : {}),
    ...(routineRun?.key ? { routineRun } : {}),
    ...(elapsedSeconds != null ? { elapsedSeconds } : {}),
    ...(clockTimed ? { clockTimed: true } : {}),
    ...(weightNotRecorded ? { weightNotRecorded: true } : {}),
    ...(repsNotRecorded ? { repsNotRecorded: true } : {}),
    ...(timeZone ? { timeZone } : {}),
  });
}

export function logSetIntoSession(sessionId, { exerciseId, weight, unit, reps, durationSeconds, distance, distanceUnit, idempotencyKey, clientLoggedAt }) {
  return apiClient.post(`/api/sessions/${sessionId}/sets`, {
    exerciseId,
    weight,
    reps,
    durationSeconds,
    idempotencyKey,
    clientLoggedAt,
    ...(unit ? { unit } : {}),
    ...(distance > 0 ? { distance, distanceUnit } : {}),
  });
}

// A set's distance is left as it was unless `distance` is sent; 0 takes it off. That is what keeps an
// edit from an older app, which doesn't know about distance, from erasing one. `warmup` is the same: true
// marks the set, false takes the mark off, and left out it stays as it was.
export function editSet(setId, { weight, reps, durationSeconds, distance, distanceUnit, warmup }) {
  return apiClient.patch(`/api/sets/${setId}`, {
    weight,
    reps,
    durationSeconds,
    ...(distance != null ? { distance, distanceUnit } : {}),
    ...(warmup != null ? { warmup } : {}),
  });
}

export function deleteSet(setId) {
  return apiClient.delete(`/api/sets/${setId}`);
}

export function listSessionSets(sessionId, exerciseId) {
  return apiClient.get(`/api/sessions/${sessionId}/sets?exerciseId=${exerciseId}`);
}
