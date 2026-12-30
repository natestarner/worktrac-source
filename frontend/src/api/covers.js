import { apiClient } from './client';

// A creator's cover photo on their own routine or program (CoverController). `kind` is 'routines' or 'programs'.
// Online-only (useGatedMutation).
const path = (personId, kind, id) => `/api/people/${personId}/${kind}/${id}/cover`;

// The photo itself is the whole body, a JPEG (lib/coverUpload.js), its framing in the address.
export function addCover(personId, kind, id, photo, { x, y, zoom }) {
  return apiClient.uploadPhoto(`${path(personId, kind, id)}?${new URLSearchParams({ x, y, zoom })}`, photo);
}

export function frameCover(personId, kind, id, { x, y, zoom }) {
  return apiClient.put(path(personId, kind, id), { x, y, zoom });
}

export function removeCover(personId, kind, id) {
  return apiClient.delete(path(personId, kind, id));
}
