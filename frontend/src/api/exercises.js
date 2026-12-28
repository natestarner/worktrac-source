import { apiClient } from './client';

// The full catalog, used for search. Exercises carry no taxonomy of their own -- organization is
// via per-person tags (see setExerciseTags below).
export function listExercises() {
  return apiClient.get('/api/exercises');
}

// idempotencyKey lets an offline-created exercise's create be replayed safely -- the server dedupes
// on it (ExerciseService.add) and returns the same row instead of inserting a duplicate.
// trackingType is create-only ('strength' | 'duration') -- what a set of this exercise measures.
// Absent => 'strength'. The backend has no setter for it after creation: flipping it would
// reinterpret every set already logged against the exercise.
// primaryMuscles / secondaryMuscles are optional muscle codes (utils/muscles.js). The server drops
// codes it does not know rather than refusing -- this is a durable write -- and ignores them when
// the create resolves to an existing exercise.
// loadType is create-only and optional ('external' | 'bodyweight', utils/exerciseLoad.js); absent or
// unknown reads as 'external' on the server, never a 400.
// imageKey is optional too: the picture chosen for it (utils/exerciseImage.js, utils/exerciseIcons.js).
// The server ignores a key it doesn't know rather than refusing.
export function addExercise({ name, idempotencyKey, trackingType, primaryMuscles, secondaryMuscles, loadType, imageKey }) {
  return apiClient.post('/api/exercises', { name, idempotencyKey, trackingType, primaryMuscles, secondaryMuscles, loadType, imageKey });
}

// Sets whether a household exercise expects a weight ('external') or is done at bodyweight with
// weight added on top ('bodyweight'). Online-only (gated), same "who may" as muscles; library
// exercises refuse. Answers with the exercise's catalog row.
export function updateExerciseLoadType(exerciseId, loadType) {
  return apiClient.put(`/api/exercises/${exerciseId}/load-type`, { loadType });
}

// Replaces a household exercise's muscles. Online-only (gated): the person who added it, or the
// account owner; library exercises refuse. Answers with the exercise's catalog row.
export function updateExerciseMuscles(exerciseId, { primary, secondary }) {
  return apiClient.put(`/api/exercises/${exerciseId}/muscles`, { primaryMuscles: primary, secondaryMuscles: secondary });
}

// Changes a household exercise's picture; null takes it off. Online-only (gated), same "who may" as
// muscles; library exercises refuse. Answers with the exercise's catalog row.
export function updateExercisePicture(exerciseId, imageKey) {
  return apiClient.put(`/api/exercises/${exerciseId}/picture`, { imageKey });
}

// What a pasted YouTube link would show, to play before saving it: the catalog's `video` shape, or a 400 saying why
// it can't be used. A read, though it is a POST: the link goes in the body.
export function lookUpVideo(link) {
  return apiClient.post('/api/exercises/video-lookup', { link });
}

// Puts a how-to video on a household exercise; null takes it off. Online-only (gated), and only for whoever manages
// the household's exercises: a member can't, even on one they added. Answers with the exercise's catalog row.
export function updateExerciseVideo(exerciseId, link) {
  return apiClient.put(`/api/exercises/${exerciseId}/video`, { link });
}

export function updateExercise(exerciseId, { name }) {
  return apiClient.put(`/api/exercises/${exerciseId}`, { name });
}

export function removeExercise(exerciseId) {
  return apiClient.delete(`/api/exercises/${exerciseId}`);
}

// --- Per-person view: the Log picker list (favorites UNION logged), favoriting, tag
// application, and the custom setup-field overlay ---

export function listPersonExercises(personId) {
  return apiClient.get(`/api/people/${personId}/exercises`);
}

export function favoriteExercise(personId, exerciseId) {
  return apiClient.put(`/api/people/${personId}/exercises/${exerciseId}/favorite`);
}

export function unfavoriteExercise(personId, exerciseId) {
  return apiClient.delete(`/api/people/${personId}/exercises/${exerciseId}/favorite`);
}

export function setExerciseTags(personId, exerciseId, tagNames) {
  return apiClient.put(`/api/people/${personId}/exercises/${exerciseId}/tags`, { tags: tagNames });
}

// This person's bar on this exercise, all three each time: null leaves it to the exercise (utils/plates.js).
export function setExercisePlates(personId, exerciseId, { showPlates, barWeight, barUnit }) {
  return apiClient.put(`/api/people/${personId}/exercises/${exerciseId}/plates`, { showPlates, barWeight, barUnit });
}

export function listCustomFields(personId, exerciseId) {
  return apiClient.get(`/api/people/${personId}/exercises/${exerciseId}/custom-fields`);
}

export function addCustomField(personId, exerciseId, name) {
  return apiClient.post(`/api/people/${personId}/exercises/${exerciseId}/custom-fields`, { name });
}

export function updateCustomField(personId, exerciseId, fieldId, { name, value }) {
  return apiClient.put(`/api/people/${personId}/exercises/${exerciseId}/custom-fields/${fieldId}`, { name, value });
}

export function removeCustomField(personId, exerciseId, fieldId) {
  return apiClient.delete(`/api/people/${personId}/exercises/${exerciseId}/custom-fields/${fieldId}`);
}
