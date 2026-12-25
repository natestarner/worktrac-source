// The workout in Apple Health that keeps a routine's Lock Screen card moving while the phone is locked.
//
// Web: nothing, and never a question. A browser has no Lock Screen card.
//
// App (iOS 26 and later): iOS stops an app on a locked phone unless it is running a workout. While a
// routine plays, the native half (ios/App/App/WorkoutSessionPlugin.swift) runs one, so it can put each
// coming step on the card (liveActivity.js). It reads nothing from Health and discards the workout.
// Saving finished workouts is separate (health.js).
//
// Refused, turned off later or lost partway: 'off'. The card then counts the step it is on, and the
// step notifications (notifications.js) say the rest, as on any iPhone without this.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let workoutSession = null;
function plugin() {
  if (!workoutSession) workoutSession = registerPlugin('WorkoutSession');
  return workoutSession;
}

const available = () => isNativeApp() && nativePlatform() === 'ios';

/**
 * Keeps a workout running until `until` (a clock time, ms) for the routine `key`. Returns 'on', 'off',
 * or 'ask' when Apple's permission page hasn't been shown yet.
 */
export async function keepWorkoutSession(key, until) {
  if (!available()) return 'off';
  try {
    const { state } = await plugin().keep({ key, until });
    return state;
  } catch (error) {
    console.warn('[workout-session] could not start:', error?.message ?? error);
    return 'off';
  }
}

/** Shows Apple's permission page and returns once the person is done with it. */
export async function askForWorkoutAccess() {
  if (!available()) return;
  try {
    await plugin().ask();
  } catch (error) {
    console.warn('[workout-session] could not ask:', error?.message ?? error);
  }
}

/** Ends the workout. Safe when there is none. */
export async function endWorkoutSession() {
  if (!available()) return;
  try {
    await plugin().end();
  } catch (error) {
    console.warn('[workout-session] could not end:', error?.message ?? error);
  }
}
