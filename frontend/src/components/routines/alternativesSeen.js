// "2 exercises have alternatives. Tap one to choose yours." goes once somebody on this device has opened
// one of that routine's. A line of help, not a setting, so it stays on the device: losing it shows the line
// once more. Storage that can't be read or written is the same as never having seen it.
const KEY = 'huddle.alternativesSeen';
const KEPT = 50;

function read() {
  try {
    const ids = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

export function haveSeenAlternatives(routineId) {
  return read().includes(String(routineId));
}

export function markAlternativesSeen(routineId) {
  if (haveSeenAlternatives(routineId)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...read(), String(routineId)].slice(-KEPT)));
  } catch {
    // Shown again next time.
  }
}
