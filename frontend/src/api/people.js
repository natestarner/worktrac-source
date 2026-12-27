import { apiClient } from './client';

export function listPeople() {
  return apiClient.get('/api/people');
}

export function addPerson(name, color) {
  return apiClient.post('/api/people', { name, color });
}

export function updatePerson(personId, name) {
  return apiClient.patch(`/api/people/${personId}`, { name });
}

// `color` is one of utils/personColors.js's keys.
export function setPersonColor(personId, color) {
  return apiClient.put(`/api/people/${personId}/color`, { color });
}

export function removePerson(personId) {
  return apiClient.delete(`/api/people/${personId}`);
}

// Household-wide setting, configured per person. Persisted account-side (not per-device) so it's
// consistent across devices and every person's toggle can be shown at once in Settings.
export function setRestTimerPreference(personId, enabled) {
  return apiClient.put(`/api/people/${personId}/rest-timer-preference`, { enabled });
}

// The Log screen's +/- step sizes, per person. Both are written together because Settings
// configures them together and a single write can't be half-applied.
export function setStepperIncrements(personId, weightIncrement, durationIncrementSeconds) {
  return apiClient.put(`/api/people/${personId}/stepper-increments`, { weightIncrement, durationIncrementSeconds });
}

// Whether Log offers this person a little more once they hit their target (V192).
export function setSuggestWeights(personId, enabled) {
  return apiClient.put(`/api/people/${personId}/suggested-weights`, { enabled });
}
