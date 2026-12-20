import { apiClient, AUTH_TIMEOUT_MS } from './client';

// The local-only one-click sign-in (routes/DevLoginPage.jsx). The backend routes exist only under
// the API's `local` Spring profile (devlogin/DevLoginController) and answer 404 everywhere else.
// Only imported behind `import.meta.env.DEV`, so production and native builds drop this module.

export function listDevAccounts() {
  return apiClient.get('/api/dev/login/accounts');
}

export function devLogin(email) {
  return apiClient.post('/api/dev/login', { email }, { timeoutMs: AUTH_TIMEOUT_MS });
}
