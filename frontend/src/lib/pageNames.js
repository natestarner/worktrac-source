// The page a pathname is counted as, for the anonymous page counts (lib/native/pageViews.js), or null
// for one that is not counted. A route PATTERN, never the real path, so an id never leaves the
// device: every exercise's screen is "/app/log/exercise".
//
// The server keeps its own allowlist (PagePaths.java) and drops anything not on it, so a page added
// here without being added there is simply not counted. Keep the two lists together.
const COUNTED = new Set([
  '/welcome',
  '/login',
  '/register',
  '/confirm-email',
  '/forgot-password',
  '/reset-password',
  '/join',
  '/secure-account',
  '/checkout-complete',
  '/billing-done',
  '/app/log',
  '/app/log/search',
  '/app/log/exercise',
  '/app/history',
  '/app/prs',
  '/app/routines',
  '/app/trends',
  '/app/settings',
  '/app/profile',
  '/app/roster',
  '/app/check-ins',
  '/app/body-weight',
  '/app/family',
  '/app/billing',
  '/app/help',
  '/app/contact',
]);

export function pageNameFor(pathname) {
  if (typeof pathname !== 'string') return null;
  let page = pathname.toLowerCase();
  if (page.length > 1 && page.endsWith('/')) page = page.slice(0, -1);
  if (page.startsWith('/app/log/exercise/')) page = '/app/log/exercise';
  // An exercise's page and a routine's are part of Trends, and counted as it.
  if (/^\/app\/trends\/(exercise|routine)\//.test(page)) page = '/app/trends';
  return COUNTED.has(page) ? page : null;
}
