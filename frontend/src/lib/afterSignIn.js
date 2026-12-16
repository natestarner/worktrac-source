// Where to go after signing in, when something sent the person to /login on the way somewhere.
//
// Two pages send a signed-out person through /login and back: the AI connector's consent page (an
// AI app opens /connect?request=…), and following a family routine on your own phone (an invitation
// email's link, /app/follow/<group>?person=<id>; phase 6). sessionStorage, so it belongs to this tab
// and dies with it, and is read once.
//
// ⚠️ Only those two exact shapes are accepted, read AND written. A general "return to any path" is
// an open redirect waiting for a caller that forwards a value from a URL; these have nothing to
// forward but our own routes, with a key of the server's own alphabet.

const KEY = 'huddle-after-sign-in';
const ALLOWED_PATHS = [
  /^\/connect\?request=[A-Za-z0-9_-]{1,64}$/,
  /^\/app\/follow\/[A-Za-z0-9_-]{1,64}(\?person=\d{1,18})?$/,
];
const isAllowed = (path) => typeof path === 'string' && ALLOWED_PATHS.some((re) => re.test(path));

export function rememberAfterSignIn(path) {
  if (!isAllowed(path)) return;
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
    return isAllowed(path) ? path : fallback;
  } catch {
    return fallback;
  }
}
