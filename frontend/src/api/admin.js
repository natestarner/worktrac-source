import { apiClient } from './client';

export function getOverview() {
  return apiClient.get('/api/admin/overview');
}

export function listAccounts() {
  return apiClient.get('/api/admin/accounts');
}

// Exercises people added as their own, by how many households wanted each (AdminExercises).
export function getWantedExercises() {
  return apiClient.get('/api/admin/wanted-exercises');
}

// The how-to video curation queue: library exercises with no video to show (AdminVideos).
export function getLibraryVideos() {
  return apiClient.get('/api/admin/library-videos');
}

export function listPeople() {
  return apiClient.get('/api/admin/people');
}

// Every login in every household: how it signs in, when it was last used, and on what (AdminLogins).
export function listLogins() {
  return apiClient.get('/api/admin/logins');
}

// Server failures requests were answered with: totals, groups and the newest one by one (AdminErrors).
export function getErrors() {
  return apiClient.get('/api/admin/errors');
}

// Anonymous daily page counts, referrers and the sign-up funnel (AdminPages).
export function getPageViews() {
  return apiClient.get('/api/admin/page-views');
}

export function listPendingRegistrations() {
  return apiClient.get('/api/admin/pending-registrations');
}

export function listRegistrationEvents() {
  return apiClient.get('/api/admin/registration-events');
}

export function listContactMessages() {
  return apiClient.get('/api/admin/contact-messages');
}

export function getRegistrationAlertSettings() {
  return apiClient.get('/api/admin/registration-alert-settings');
}

export function updateRegistrationAlertSettings(settings) {
  return apiClient.put('/api/admin/registration-alert-settings', settings);
}

export function getHealth() {
  return apiClient.get('/api/admin/health');
}

// Both only exist as routes in local/lower -- see TestDataAdminController's own comment for why
// this is gated at the Spring bean level, not just hidden here.
export function previewTestData() {
  return apiClient.get('/api/admin/test-data/preview');
}

// A longer-than-default timeout, not the shared 15s. The server stops itself after ~40s
// (TestDataCleanupService.MANUAL_BUDGET), committing each batch of households as it goes, and
// replies with `complete: false` and how many are left when there is more -- so one press never
// outlives this timeout, and a backlog is cleared by pressing again. (The default 15s once fired
// before a single-transaction delete finished, and the client timing out never cancels the
// backend's work, so nobody could see the outcome; lower's two-week sweep now keeps the backlog
// small anyway.) The 20s between the budget and this timeout covers a cold lower and the last
// batch in flight.
export function deleteTestData() {
  return apiClient.delete('/api/admin/test-data', undefined, { timeoutMs: 60000 });
}

// The admin portal's only writes besides the alert-settings toggle and the e2e test-data purge:
// grant a household a paid plan outright, or take that grant back. See
// .claude/rules/admin-portal.md's third sanctioned exception.
//
// The body carries the tier, the band (Pro only) and the reason -- and deliberately nothing else.
// The household is the path segment, and the acting admin is whoever the bearer token says they
// are: the server reads it from the security context and would ignore an actorEmail here, because
// an audit trail a caller can write their own name into is not one.
export function grantComp(accountId, { plan, band, note }) {
  return apiClient.post(`/api/admin/accounts/${accountId}/comp`, { plan, band, note });
}

export function revokeComp(accountId) {
  return apiClient.delete(`/api/admin/accounts/${accountId}/comp`);
}

// Early access (V137): switches one unreleased feature on or off for one household, production
// included, so a phase can be tried on one household before anyone else sees it.
export function setEarlyAccess(accountId, feature, enabled) {
  return apiClient.put(`/api/admin/accounts/${accountId}/early-access/${encodeURIComponent(feature)}`, { enabled });
}

// The YouTube videos nobody can use in Huddle (V230), newest first, and the two ways one gets on and off the list.
export function getTurnedOffVideos() {
  return apiClient.get('/api/admin/turned-off-videos');
}

// `video`: a YouTube link, or a video's id.
export function turnOffVideo(video) {
  return apiClient.post('/api/admin/turned-off-videos', { video });
}

export function turnOnVideo(videoId) {
  return apiClient.delete(`/api/admin/turned-off-videos/${encodeURIComponent(videoId)}`);
}

// Whether a household can share by link (V231). Off, its links stop opening and it can make no new ones.
export function setSharingOff(accountId, off) {
  return apiClient.put(`/api/admin/accounts/${accountId}/sharing`, { off });
}

// Explore (Duet loop 2): which login is this environment's Huddle login, and which of its routines
// show in Explore (AdminExplore). Each write answers with the page's new state.
export function getAdminExplore() {
  return apiClient.get('/api/admin/explore');
}

export function setAdminExploreLogin(email) {
  return apiClient.put('/api/admin/explore/login', { email });
}

export function setAdminExploreShown(routineId, shown) {
  return apiClient.put(`/api/admin/explore/${routineId}`, { shown });
}

export function setAdminExploreProgramShown(programId, shown) {
  return apiClient.put(`/api/admin/explore/programs/${programId}`, { shown });
}
