import { apiClient } from './client';

// Sharing a routine by link, the public shared page, Add, and Explore (Duet loop 2). Every write is
// online-only (useGatedMutation); none of these is replayed from the outbox.

// Shares the routine, or answers with its link when it is already shared: { code, url, targets }. The url is
// built by the server from this environment's web address (inside the app the page's own origin is
// capacitor://localhost, which nobody else can open). `targets` says that this app's sheet tells the sharer the sets
// and reps go too; the answer's says whether they do, which an older link's never do.
export function shareRoutine(personId, routineId) {
  return apiClient.post(`/api/people/${personId}/routines/${routineId}/share?targets=true`);
}

export function stopSharingRoutine(personId, routineId) {
  return apiClient.delete(`/api/people/${personId}/routines/${routineId}/share`);
}

// The routine behind a live link, signed in or not. An off or unknown link is a 404; too many opens
// from one place is a 429.
export function getSharedRoutine(code) {
  return apiClient.get(`/api/shared/${encodeURIComponent(code)}`);
}

// Makes `personId`'s own copy: { routine, alreadyHad }. A second Add answers with the copy they have.
export function addSharedRoutine(code, personId) {
  return apiClient.post(`/api/shared/${encodeURIComponent(code)}/add`, { personId });
}

// What changed on the routine this copy came from: { version, name, sourceName, edited, routine, steps }
// (utils/routineUpdate.js words it). A 404 means the original isn't shared anymore.
export function getRoutineUpdate(personId, routineId) {
  return apiClient.get(`/api/people/${personId}/routines/${routineId}/update`);
}

// "Update my copy" and "Keep mine" both name the version the person was shown. Update answers 409 if the
// original changed again since.
export function takeRoutineUpdate(personId, routineId, version) {
  return apiClient.post(`/api/people/${personId}/routines/${routineId}/update`, { version });
}

export function dismissRoutineUpdate(personId, routineId, version) {
  return apiClient.post(`/api/people/${personId}/routines/${routineId}/update/dismiss`, { version });
}

// ## A program by its link: the same five, answered for a whole program

export function shareProgram(personId, programId) {
  return apiClient.post(`/api/people/${personId}/programs/${programId}/share`);
}

export function stopSharingProgram(personId, programId) {
  return apiClient.delete(`/api/people/${personId}/programs/${programId}/share`);
}

// { code, name, note, timesAround, sharedBy, creator, workouts: [{ week, routine }], routines }: a workout names
// its routine by its place in `routines`, each as getSharedRoutine answers it.
export function getSharedProgram(code) {
  return apiClient.get(`/api/shared-programs/${encodeURIComponent(code)}`);
}

// Makes `personId`'s own copy, not started: { program, alreadyHad }.
export function addSharedProgram(code, personId) {
  return apiClient.post(`/api/shared-programs/${encodeURIComponent(code)}/add`, { personId });
}

// utils/programUpdate.js words it.
export function getProgramUpdate(personId, programId) {
  return apiClient.get(`/api/people/${personId}/programs/${programId}/update`);
}

export function takeProgramUpdate(personId, programId, version) {
  return apiClient.post(`/api/people/${personId}/programs/${programId}/update`, { version });
}

export function dismissProgramUpdate(personId, programId, version) {
  return apiClient.post(`/api/people/${personId}/programs/${programId}/update/dismiss`, { version });
}

// Explore: { creator, routines, programs }. None of either means no Explore section.
export function getGallery() {
  return apiClient.get('/api/gallery');
}
