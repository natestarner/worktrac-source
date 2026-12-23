// Whether the Siri tip on the Routines page (SiriTip.jsx) has been put away on this device. Per
// device, not per person: it is about this phone. Storage that isn't there (private mode) just
// means the tip can come back.
const KEY = 'huddle-siri-tip-dismissed';

export function isSiriTipDismissed() {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function dismissSiriTip() {
  try {
    localStorage.setItem(KEY, 'true');
  } catch {
    // Nothing to do: see above.
  }
}
