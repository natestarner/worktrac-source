import { apiClient, AUTH_TIMEOUT_MS } from './client';

// Changing the email your own login signs in with (EmailChangeService on the server).
//
// Online-only (Tier-3), like changing your password: confirming MINTS a session token (the change
// bumps token_version, signing every other device out), so there is nothing to queue and nothing
// cached behind it. AUTH_TIMEOUT_MS on every call that carries a credential or mints a session, for
// the reason api/password.js gives: an aborted one has no fallback behind it.

/** The change waiting for its code, or null (204). A plain read: the default timeout. */
export function getPendingEmailChange() {
  return apiClient.get('/api/user/email/change');
}

/**
 * Checks the proof and mails a code to the new address. Nothing changes yet. The proof is the
 * current password, or for a login with none, `reconfirmation` from an Apple / Google sign-in.
 */
export function startEmailChange({ newEmail, currentPassword, reconfirmation }) {
  return apiClient.post(
    '/api/user/email/change',
    { newEmail, currentPassword, reconfirmation },
    { timeoutMs: AUTH_TIMEOUT_MS },
  );
}

export function resendEmailChangeCode() {
  return apiClient.post('/api/user/email/change/resend', undefined, { timeoutMs: AUTH_TIMEOUT_MS });
}

/**
 * ⚠️ Answers a REPLACEMENT SESSION. The change bumps token_version, so the token that made this
 * request is dead the moment it succeeds: the caller MUST put the returned token through
 * AuthContext.establishSession (AuthContext.confirmEmailChange does).
 */
export function confirmEmailChange({ code }) {
  return apiClient.post('/api/user/email/change/confirm', { code }, { timeoutMs: AUTH_TIMEOUT_MS });
}

export function cancelEmailChange() {
  return apiClient.delete('/api/user/email/change', undefined, { timeoutMs: AUTH_TIMEOUT_MS });
}

/**
 * The "This wasn't me" link from the old address's notice: is it still good, and which address
 * does it put back? Token-gated and permitAll, like the invite preview.
 */
export function previewSecureAccount({ changeId, token }) {
  return apiClient.post(
    '/api/auth/email-change/secure/preview',
    { changeId, token },
    { timeoutMs: AUTH_TIMEOUT_MS },
  );
}

/** Uses the link: the old address back, a new password, every device signed out. Signs nobody in. */
export function secureAccount({ changeId, token, newPassword }) {
  return apiClient.post(
    '/api/auth/email-change/secure',
    { changeId, token, newPassword },
    { timeoutMs: AUTH_TIMEOUT_MS },
  );
}
