import { apiClient } from './client';
import { downloadCsv } from './export';

// Body weight, for adults who turned it on. One a day, so saving or removing a day twice changes nothing.
export function listBodyWeights(personId) {
  return apiClient.get(`/api/people/${personId}/body-weights`);
}

export function putBodyWeight(personId, date, { weight, unit }) {
  return apiClient.put(`/api/people/${personId}/body-weights/${date}`, { weight, unit });
}

export function removeBodyWeight(personId, date) {
  return apiClient.delete(`/api/people/${personId}/body-weights/${date}`);
}

// Turning it on says the person is 18 or older. Turning it off deletes their weights.
export function setBodyWeightTracking(personId, enabled) {
  return apiClient.put(`/api/people/${personId}/body-weight-tracking`, { enabled, adult: enabled });
}

export function downloadBodyWeightCsv(personId) {
  return downloadCsv(`/api/people/${personId}/body-weights.csv`, 'body-weight.csv');
}
