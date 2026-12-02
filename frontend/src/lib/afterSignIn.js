// Where to go after signing in, when something sent the person to /login on the way somewhere.
//
// Today that is only the AI connector's consent page: Claude or ChatGPT opens /connect?request=…,
// and a person who is signed out signs in first, then lands back on it. sessionStorage, so it
// belongs to this tab and dies with it, and is read once.
//
// ⚠️ Only /connect paths are accepted, read AND written. A general "return to any path" is an
// open redirect waiting for a caller that forwards a value from a URL; this one has nothing to
// forward but our own route.

const KEY = 'huddle-after-sign-in';
const ALLOWED = /^\/connect\?request=[A-Za-z0-9_-]{1,64}$/;

export function rememberAfterSignIn(path) {
  if (!ALLOWED.test(path)) return;
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // Storage unavailable: the person lands on Log and opens the link from the AI app again.
  }
}

/** The path to go to now, or the usual Log screen. Clears what it read. */
export function takeAfterSignIn(fallback = '/app/log') {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return path && ALLOWED.test(path) ? path : fallback;
  } catch {
    return fallback;
  }
}
