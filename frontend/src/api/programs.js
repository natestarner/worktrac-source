import { apiClient } from './client';

const base = (personId) => `/api/people/${personId}/programs`;

// This person's programs, newest first: { id, name, note, timesAround, family, managedByName, managedByYou, editable,
// version, workouts: [{ id, week, routineId, name, routineType, own }], mine: null | { startedAt, endedAt,
// trainingDays, entries }, people }. Facts only: utils/programPlan.js works out what's next. The routines in them
// come with the person's routines (api/routines.js#listRoutines).
export function listPrograms(personId) {
  return apiClient.get(base(personId));
}

// { name, note, timesAround, workouts: [{ id?, week, routineId }] }. The whole program: a workout left out is taken
// out, and one sent with its `id` keeps what people did in it wherever it moves to.
export function createProgram(personId, program) {
  return apiClient.post(base(personId), program);
}

export function updateProgram(personId, programId, program) {
  return apiClient.put(`${base(personId)}/${programId}`, program);
}

export function deleteProgram(personId, programId) {
  return apiClient.delete(`${base(personId)}/${programId}`);
}

// { personIds?, startAt?: { lap, week }, trainingDays?, letThemKnow? }. Whatever program each of them was doing stops, keeping
// its place. With no startAt, a program started before carries on from where it was.
export function startProgram(personId, programId, start) {
  return apiClient.post(`${base(personId)}/${programId}/start`, start);
}

export function saveTrainingDays(personId, programId, trainingDays) {
  return apiClient.put(`${base(personId)}/${programId}/training-days`, { trainingDays });
}

export function stopProgram(personId, programId) {
  return apiClient.post(`${base(personId)}/${programId}/stop`);
}

// Something done in a program (utils/programPlan.js#ENTRY). Queued (PROGRAM_ENTRY), once per `key`.
export function recordProgramEntry(personId, programId, entry) {
  return apiClient.post(`${base(personId)}/${programId}/entries`, entry);
}
