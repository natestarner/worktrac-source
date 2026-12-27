// "Say the next exercise" (App settings, and the player's routine list): whether this device says it aloud. Off
// until turned on. Kept on the device, not on a person: it is about this phone's speaker, and on a family routine
// only one phone in the room should be talking.
import { useSyncExternalStore } from 'react';

const KEY = 'worktrac-say-next';
const listeners = new Set();
// What was chosen here, for a device that can't store it: it then holds until the app closes.
let chosen = null;

export function speaksSteps() {
  if (chosen != null) return chosen;
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false; // No storage: off, as it starts.
  }
}

export function setSpeaksSteps(on) {
  chosen = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Not remembered; `chosen` above still holds it for now.
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSpeaksSteps = () => useSyncExternalStore(subscribe, speaksSteps, () => false);

// Test seam: as a new launch would find it.
export function resetSpokenStepsForTests() {
  chosen = null;
}
