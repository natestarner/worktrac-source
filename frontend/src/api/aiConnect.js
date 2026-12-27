import { apiClient } from './client';

// The AI connector (Claude, ChatGPT and Grok reading a household's training). Every call here is
// online-only (Tier-3): approving MINTS a credential for the AI app, and the rest read or end one,
// so there is nothing to queue. docs/architecture/ai-connector.md.
//
// The request key travels in the request BODY, never the path, so it does not land in request
// logs. It already sits in the /connect URL the AI app opened, for the ten minutes it lives.

export function lookupAiConnectRequest(request) {
  return apiClient.post('/api/ai-connect/requests/lookup', { request });
}

export function approveAiConnectRequest(request, people, timeZone, adult) {
  return apiClient.post('/api/ai-connect/requests/approve', { request, people, timeZone, adult });
}

export function denyAiConnectRequest(request) {
  return apiClient.post('/api/ai-connect/requests/deny', { request });
}

export function listAiConnections() {
  return apiClient.get('/api/ai-connect/connections');
}

export function disconnectAiConnection(connectionId) {
  return apiClient.delete(`/api/ai-connect/connections/${connectionId}`);
}
