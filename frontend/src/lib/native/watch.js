// Huddle on Apple Watch: the page's side of it.
//
// Web, and an iPad: nothing. A Watch pairs only with an iPhone.
//
// iPhone app: the page hands the native half (ios/App/App/WatchLink.swift) what the Watch needs to run a
// workout by itself (utils/watchPlan.js), plus the sign-in, because native code saves the Watch's sets while
// this page is frozen on a locked phone. Native keeps the sign-in in the Keychain. When the page runs
// again it takes over whatever native still holds (components/watch/WatchSync.jsx).
//
// Failures lose nothing: native keeps a set until `forgetWatchSets` names it.
import { registerPlugin } from '@capacitor/core';
import { getAuthToken } from '../../api/client';
import { getApiUrl } from '../../config';
import { CLIENT_ID } from '../appBuild';
import { getCorrelationId } from '../correlationId';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let watch = null;
function plugin() {
  if (!watch) watch = registerPlugin('Watch');
  return watch;
}

const available = () => isNativeApp() && nativePlatform() === 'ios';

async function call(what, run) {
  if (!available()) return undefined;
  try {
    return await run();
  } catch (error) {
    console.warn(`[watch] could not ${what}:`, error?.message ?? error);
    return undefined;
  }
}

/**
 * Calls `onChange` with what native holds, now and whenever it changes:
 * { installed, login, runningUntil, sets, routines, finished }. Returns a function that stops it.
 */
export function listenForWatch(onChange) {
  if (!available()) return () => {};
  let stopped = false;
  let handle = null;
  const read = () =>
    call('read its sets', async () => {
      const { held } = await plugin().held();
      if (!stopped) onChange(JSON.parse(held));
    });
  call('listen', async () => {
    handle = await plugin().addListener('changed', read);
    if (stopped) handle.remove();
  });
  read();
  return () => {
    stopped = true;
    handle?.remove();
  };
}

/**
 * What the Watch works from. `login` scopes everything native holds to one sign-in. `maySend`: nothing is
 * waiting in this page's own queue, so native may send a set without jumping ahead of it.
 */
export function publishToWatch({ login, plan, maySend }) {
  const token = getAuthToken();
  if (!token) return Promise.resolve();
  return call('publish', () =>
    plugin().publish({
      login,
      plan: JSON.stringify(plan),
      maySend,
      auth: JSON.stringify({ api: getApiUrl('/api'), token, client: CLIENT_ID, correlationId: getCorrelationId() }),
    }));
}

/** Native may drop these: the page's own queue has them, or the server does. */
export const forgetWatchSets = (keys) => (keys.length ? call('forget', () => plugin().forget({ keys })) : Promise.resolve());

/** Signed out: takes the sign-in and the plan away. Sets already logged stay for that login's return. */
export const clearWatch = () => call('clear', () => plugin().clear());

/** Opens Huddle on the Watch, for a workout just started here. Never waited for: a Watch that is off never answers. */
export const openOnWatch = () => void call('open the Watch app', () => plugin().open());
