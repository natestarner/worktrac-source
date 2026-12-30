// The minimum build the "A new version is ready" bar (UpdateAppBanner.jsx) was last closed for on this
// device. The number, not a yes or no: raising the minimum again is a new thing to ask, so the bar
// comes back for it and stays away until then. Per device, not per person: it is about this app.
const KEY = 'huddle-update-closed-for';

export function readUpdateClosedFor() {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}

export function closeUpdateFor(minimum) {
  try {
    localStorage.setItem(KEY, String(minimum));
  } catch {
    // Storage that isn't there (private mode) just means the bar comes back on the next open.
  }
}
