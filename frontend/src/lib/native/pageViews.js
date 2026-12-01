// Anonymous page counts (POST /public/page-views): one tiny beacon per page opened, which adds one to
// that page's count for the day. Nothing identifying is sent -- no token, no account, no person --
// and the server stores no IP (PageViewController, V114).
//
// WEB ONLY. The App Store app sends nothing: its privacy label says Huddle collects no usage data,
// and keeping that true was part of choosing anonymous counts (docs/architecture/admin-portal.md).
// That is a platform decision, which is why it lives in lib/native rather than as a branch in a
// component.
//
// navigator.sendBeacon, not api/client.js, and deliberately: a count is fire-and-forget, nothing
// waits on it, and it must never feed reachabilityMonitor (a dropped beacon in a basement is not a
// sign the backend is struggling) or trip the 401 handler. A text/plain beacon also needs no CORS
// preflight. If the browser refuses to queue it, the page simply isn't counted.
import { getApiUrl } from '../../config';
import { isNativeApp } from './platform';

export function sendPageView(page) {
  if (!page || isNativeApp()) return false;
  try {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false;
    return navigator.sendBeacon(getApiUrl('/public/page-views'), JSON.stringify({ source: 'APP', page }));
  } catch {
    // A count is never worth an error.
    return false;
  }
}
