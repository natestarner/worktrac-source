import { apiClient } from './client';

// A trainer's reminder to one client, from the roster (Pro). 204; the server refuses a second one within
// a day (429) in words written for the trainer.
export function remindClient(personId) {
  return apiClient.post(`/api/people/${personId}/reminder`, {});
}

// Whether this login hears from its trainer: { on }. Its own choice, so neither call names a person.
export function getTrainerMessages() {
  return apiClient.get('/api/trainer-messages');
}

export function setTrainerMessages(on) {
  return apiClient.put('/api/trainer-messages', { on });
}
