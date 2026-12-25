// Saving finished workouts to Apple Health. Which ones, and when: lib/healthSaving.js.
//
// Web, and an iPad: 'none', so nothing is offered. An iPad can't hear from the Apple Watch, so it couldn't
// know which workouts the Watch has saved already.
//
// iPhone app: ios/App/App/HealthSavePlugin.swift writes the time and "strength training", and reads nothing.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let health = null;
function plugin() {
  if (!health) health = registerPlugin('HealthSave');
  return health;
}

const available = () => isNativeApp() && nativePlatform() === 'ios';

/** 'none' (not on this device), 'ask' (not asked yet), 'allowed' or 'refused'. */
export async function healthAccess() {
  if (!available()) return 'none';
  try {
    return (await plugin().access()).access;
  } catch (error) {
    console.warn('[health] could not check:', error?.message ?? error);
    return 'none';
  }
}

/** Shows Apple's permission page if iOS still will (it asks once), and returns the access there is then. */
export async function askForHealthAccess() {
  if (!available()) return 'none';
  try {
    return (await plugin().ask()).access;
  } catch (error) {
    console.warn('[health] could not ask:', error?.message ?? error);
    return 'ask';
  }
}

/**
 * Saves one workout; `from` and `to` are clock times (ms). The same `id` again replaces it.
 * Returns 'saved', 'onWatch' (the Apple Watch saved it, so it must never be saved here) or 'later'.
 */
export async function saveToHealth({ id, from, to }) {
  if (!available()) return 'later';
  try {
    return (await plugin().save({ id, from, to })).result;
  } catch (error) {
    console.warn('[health] could not save:', error?.message ?? error);
    return 'later';
  }
}
