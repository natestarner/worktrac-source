// The Live Activity: the workout's clock on the iPhone's Lock Screen, in the Dynamic Island and on a
// paired Apple Watch.
//
// Web: nothing. A browser has no Lock Screen card.
//
// App (iOS 16.2 and later): the page hands over what the card says (components/timed/
// liveActivityContent.js) whenever that changes, and iOS draws it and counts by itself, with this page
// frozen. The native half is ios/App/App/LiveActivityPlugin.swift; the drawing is ios/App/HuddleWidgets.
// Nothing is sent anywhere, and a card can only open the app, never change a workout.
//
// Failures lose nothing: the timers on screen don't depend on the card.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let liveActivity = null;
function plugin() {
  if (!liveActivity) liveActivity = registerPlugin('LiveActivity');
  return liveActivity;
}

const available = () => isNativeApp() && nativePlatform() === 'ios';

const asCall = (content) => ({ key: content.key, staleAt: content.staleAt ?? 0, content: JSON.stringify(content) });

/**
 * Shows the card, or changes the one already up. `ahead` is what it should say later, [{ at, content }]:
 * the native side makes those changes on time while the phone lets it run, page or no page.
 */
export async function showLiveActivity(content, ahead = []) {
  if (!available()) return;
  try {
    // As text: the card's fields are read once, by the Swift type both the app and the widget share.
    await plugin().show({
      ...asCall(content),
      ahead: ahead.map(({ at, content: later }) => ({ at, ...asCall(later) })),
    });
  } catch (error) {
    console.warn('[live-activity] could not show:', error?.message ?? error);
  }
}

/**
 * Hands over the card of every part of a routine (liveActivityContent.js#routineCards) as text, or null for none: what
 * the card says after a tap on the Apple Watch while this page is frozen. An app from before this has no such
 * call, and its card then waits for the page, as it always did.
 */
export async function setLiveActivityCards(cards) {
  if (!available()) return;
  try {
    await plugin().cards({ cards: cards ?? '' });
  } catch (error) {
    console.warn('[live-activity] could not hand over the cards:', error?.message ?? error);
  }
}

/** Takes the card down. Safe when there is none, and clears one an earlier launch left up. */
export async function endLiveActivity() {
  if (!available()) return;
  try {
    await plugin().end();
  } catch (error) {
    console.warn('[live-activity] could not end:', error?.message ?? error);
  }
}
