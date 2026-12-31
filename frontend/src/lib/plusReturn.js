// Where somebody was when they tapped a Plus lock (components/shared/PlusLock.jsx), so an upgrade ends back there
// with what they had typed.
//
// Inside the app the history entry they came from carries it, and Back finds it (hooks/useReopen.js). Paying on the
// web is the exception: Stripe loads the page again from its own address, with no entry to go back to. So the place
// waits here from "Upgrade to Plus" until "It's all open" is closed, is read once, and dies with the tab.

const KEY = 'huddle-plus-return';
const isPlace = (place) => typeof place?.path === 'string' && place.path.startsWith('/app/');

// Null forgets: an upgrade from the menu must not end on a sheet somebody left half filled in earlier.
export function keepPlusReturn(place) {
  try {
    if (isPlace(place)) sessionStorage.setItem(KEY, JSON.stringify(place));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: the upgrade ends on Plan & billing, as it does from the menu.
  }
}

export function takePlusReturn() {
  try {
    const place = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return isPlace(place) ? place : null;
  } catch {
    return null;
  }
}
