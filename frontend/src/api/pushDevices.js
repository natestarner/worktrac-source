import { apiClient } from './client';

// This device's push address for the signed-in login (phase 6: the invitation to follow a family
// routine). Best effort: a failure is tried again at the next launch, and until then invitations to
// this login go by email.
export function registerPushDevice({ token, platform, appId = null }) {
  return apiClient.put('/api/push-devices', { token, platform, appId });
}

// Signing out: this device stops getting this login's invitations.
export function forgetPushDevice(token) {
  return apiClient.post('/api/push-devices/forget', { token });
}
