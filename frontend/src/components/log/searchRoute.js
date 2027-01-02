// The Log tab's routes. Which Log screen is up -- the Log page, the search, or an exercise -- is
// the URL, so Back and Forward are the browser's own (Nate, 2026-11-29: "clicking back should take
// you back to the screen which you came from").
//
// The exercise search screen has its own route so the browser's Back closes it, the way Back
// leaves any other screen. The screen itself is driven by UIContext's `exerciseSearchOpen`, which
// can change synchronously inside the tap; the route follows it (React Router renders a navigation
// after the handler that asked for it, which no tap handler can wait for). See LogTab.jsx and
// docs/architecture/exercise-search-history.md.
import { TRENDS_PATH } from '../trends/trendsRoutes';

export const EXERCISE_SEARCH_PATH = '/app/log/search';
export const LOG_PATH = '/app/log';

// An open exercise: /app/log/exercise/<id>. Ids are numbers from the server, or a
// `temp-exercise-…` string for one created but not synced yet (lib/exerciseIdMap.js).
const EXERCISE_PATH_PREFIX = `${LOG_PATH}/exercise/`;

export function exercisePath(exerciseId) {
  return `${EXERCISE_PATH_PREFIX}${encodeURIComponent(exerciseId)}`;
}

// The exercise a path names, or null for any other path. A number when it is one, so it compares
// equal to the ids in the exercise lists.
//
// ⚠️ A malformed escape (/app/log/exercise/%E0, from a hand-typed or truncated link) names no
// exercise; it must never throw. This runs during render and inside AppStateContext's reducer,
// which sits above every error boundary but the boot one, so a throw here took the whole app to
// the "Something went wrong" screen instead of showing the Log page.
export function exerciseIdFromPath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(EXERCISE_PATH_PREFIX)) return null;
  let raw;
  try {
    raw = decodeURIComponent(pathname.slice(EXERCISE_PATH_PREFIX.length));
  } catch {
    return null;
  }
  if (!raw || raw.includes('/')) return null;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

// A Log screen worth coming back to by the Log tab or a relaunch: the Log page or an exercise. Not
// the search: only a tap can raise its keyboard.
export function isLogScreenPath(pathname) {
  return pathname === LOG_PATH || exerciseIdFromPath(pathname) != null;
}

// Where the Log tab goes back to: the exercise left open, until a day has gone by without a visit to Log. Weeks later it
// hid what was next behind "← Log" (Nate, 2027-01-01).
const A_DAY_MS = 24 * 60 * 60 * 1000;
export function logPathNow(lastLogPath, lastLogAt, now = Date.now()) {
  return lastLogAt != null && now - lastLogAt > A_DAY_MS ? LOG_PATH : lastLogPath;
}

// Whether a past workout being edited stays open here: the Log screens, the search included, and the
// look at an exercise's own page, and at its workouts on History, that comes back to it ("Back to logging").
export function keepsPastWorkoutOpen({ pathname, state }) {
  return (
    isLogScreenPath(pathname) ||
    pathname === EXERCISE_SEARCH_PATH ||
    (state?.from === 'log' && (pathname === '/app/history' || pathname.startsWith(`${TRENDS_PATH}/exercise/`)))
  );
}

// A search entry left for an exercise: what it was showing, so Back can show it again.
export function keptSearchState(searchTerm, scrollY) {
  return { searchTerm: searchTerm ?? '', scrollY };
}
