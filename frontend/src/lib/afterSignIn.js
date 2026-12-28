// Where to go after signing in, when something sent the person to /login on the way somewhere.
//
// Three pages send a signed-out person through /login (or /register) and back: the AI connector's
// consent page (an AI app opens /connect?request=…), following a family routine on your own phone (an
// invitation email's link, /app/follow/<group>?person=<id>; phase 6), and a routine or program shared by link
// (/r/<code> or /p/<code>, exactly ten letters and digits; Duet loop 2), which survives signing up too. sessionStorage, so it belongs to this tab
// and dies with it, and is read once.
//
// ⚠️ Only those three exact shapes are accepted, read AND written. A general "return to any path" is
// an open redirect waiting for a caller that forwards a value from a URL; these have nothing to
// forward but our own routes, with a key of the server's own alphabet.

const KEY = 'huddle-after-sign-in';
const SHARED_LINK = /^\/[rp]\/[A-Za-z0-9]{10}$/;
const ALLOWED_PATHS = [
  /^\/connect\?request=[A-Za-z0-9_-]{1,64}$/,
  /^\/app\/follow\/[A-Za-z0-9_-]{1,64}(\?person=\d{1,18})?$/,
  SHARED_LINK,
];
const isAllowed = (path) => typeof path === 'string' && ALLOWED_PATHS.some((re) => re.test(path));

/** Remembers where to go next; true when `path` is one of the three that may be. */
export function rememberAfterSignIn(path) {
  if (!isAllowed(path)) return false;
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // Storage unavailable: the person lands on Log and opens the link from the AI app again.
  }
  return true;
}

/** The path to go to now, or the usual Log screen. Clears what it read. */
export function takeAfterSignIn(fallback = '/app/log') {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return isAllowed(path) ? path : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Whether the person is on their way back to a shared link, without clearing it. A brand-new
 * account holds its welcome and tour until it has added what it opens (Duet, C), so the sign-up pages
 * ask this before they hand over to the app.
 */
export function returningToSharedLink() {
  try {
    return SHARED_LINK.test(sessionStorage.getItem(KEY) ?? '');
  } catch {
    // Storage unavailable: the return path is gone with it, so nothing waits for Add and the welcome
    // may show at once.
    return false;
  }
}
