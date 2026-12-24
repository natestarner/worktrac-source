// "Start Upper Push in Huddle": starting a routine with Siri, the Shortcuts app or Spotlight.
//
// Web: nothing. There is no Siri to hand anything to, so every function is a no-op.
//
// App (iOS 16 and later): the page hands iOS the names of the routines on screen (`setVoiceRoutines`),
// which is how Siri knows what "Upper Push" is, and iOS hands back the one to start
// (`listenForVoiceStarts`). The native half is ios/App/App/ShortcutsPlugin.swift and
// RoutineShortcuts.swift; the starting is components/routines/VoiceStarts.jsx.
//
// A start never travels as a link. Any website or message can open a link into the app, and none of
// them should be able to start a workout; only the app's own Siri action can put a request here.
//
// Failures lose nothing: Siri keeps the names it had, or the app opens where it would have anyway.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let shortcuts = null;
function plugin() {
  if (!shortcuts) shortcuts = registerPlugin('Shortcuts');
  return shortcuts;
}

const available = () => isNativeApp() && nativePlatform() === 'ios';

/** Tells Siri which routines it can start: [{ id, name, detail }], replacing the last list. */
export async function setVoiceRoutines(routines) {
  if (!available()) return;
  try {
    await plugin().setRoutines({
      routines: routines.map(({ id, name, detail }) => ({ id: String(id), name, detail: detail ?? '' })),
    });
  } catch (error) {
    console.warn('Could not give Siri the routine names.', error);
  }
}

/** Signing out or switching household: Siri forgets the names. */
export function clearVoiceRoutines() {
  setVoiceRoutines([]);
}

/** The app's name as Siri wants to hear it ("Huddle"), or null where there is no Siri start. */
export async function voiceStartAppName() {
  if (!available()) return null;
  try {
    const { appName } = await plugin().getInfo();
    return appName || null;
  } catch (error) {
    console.warn('Could not ask whether Siri can start routines.', error);
    return null;
  }
}

/**
 * Opens the sheet that leads to this app's Siri switch in Apple's Shortcuts app. The switch looks to be
 * off until somebody answers "Turn On" to Siri's first question, and iOS won't tell the app which it is.
 */
export async function showSiriSetup() {
  if (!available()) return;
  try {
    await plugin().showSiriSetup();
  } catch (error) {
    console.warn('Could not open the Siri setup sheet.', error);
  }
}

/**
 * Calls onStart(routineId) for each routine Siri is asked to start, including one asked for before
 * the page was ready (a cold start). Returns a function that stops listening.
 */
export function listenForVoiceStarts(onStart) {
  if (!available()) return () => {};
  let stopped = false;
  let handle = null;

  // Taking is what delivers; the event and coming back to the front only say "look now". So a request
  // is never delivered twice, and an event sent while iOS had the page frozen costs nothing.
  const take = async () => {
    if (stopped) return;
    try {
      const { routineId } = await plugin().takeStartRequest();
      if (routineId && !stopped) onStart(routineId);
    } catch (error) {
      console.warn('Could not read what Siri asked for.', error);
    }
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') take();
  };
  document.addEventListener('visibilitychange', onVisible);

  (async () => {
    try {
      const listener = await plugin().addListener('startRequested', take);
      if (stopped) listener.remove();
      else handle = listener;
    } catch (error) {
      console.warn('Could not listen for Siri.', error);
    }
    take();
  })();

  return () => {
    stopped = true;
    handle?.remove();
    document.removeEventListener('visibilitychange', onVisible);
  };
}
