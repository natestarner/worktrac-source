// A sign-up whose emailed code hasn't been entered yet, kept on the device. A phone short of memory closes the app
// while the person is in their mail, and starting it again used to mean signing up all over again.
//
// Never the password: the server has it with the code. Gone once the account exists, on any other sign-in, on "Use
// a different email", and by itself when the code would no longer work.
const KEY = 'huddle-pending-sign-up';
const LASTS_MS = 15 * 60 * 1000; // the code's own life (app.email.code-expiration-minutes)

export function keepPendingSignUp(details) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...details, at: Date.now() }));
  } catch {
    // Storage unavailable: the code page still has it all for as long as it stays open.
  }
}

export function pendingSignUp() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY));
    const age = Date.now() - kept?.at;
    return kept?.email && age >= 0 && age < LASTS_MS ? kept : null;
  } catch {
    return null;
  }
}

export function clearPendingSignUp() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, or nothing to be done about it: it ends by itself.
  }
}
