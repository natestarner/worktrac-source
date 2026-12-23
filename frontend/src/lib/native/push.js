// Push notifications: the invitation to follow a family routine on your own phone (phase 6), and a
// trainer's reminder or new routine for a client. The server sends them (routinegroup/
// RoutineInviteDelivery, reminder/ClientReminderDelivery, over APNs) to a login with a working push
// address on this device, and an email otherwise.
//
// Web: every function is a no-op, and the invitation comes by email. That is today's behaviour
// exactly: a web push service is not worth building for this (notifications.js says the same).
//
// App: `syncPushRegistration` tells the server this device's push address for the signed-in login.
// It never asks iOS on its own: at launch it only registers when the person already said yes (`ask`
// false), and the question comes the first time it is about something, starting or joining a family
// routine (`ask` true), the way the rest alert waits for the first rest. A tap on the notification
// opens the follow page (`listenForPushTaps`).
//
// Failures lose nothing: an invitation with no push address goes by email, and the next launch
// tries again.
import { isNativeApp, nativePlatform } from './platform';
import { forgetPushDevice, registerPushDevice } from '../../api/pushDevices';

// The only paths a notification may open: the follow page, with the server's own key alphabet, and the
// two screens a trainer's reminder is about (ClientReminderDelivery). A notification's payload is data
// from a server, so anything else is ignored rather than routed.
const FOLLOW_PATH = /^\/app\/follow\/[A-Za-z0-9_-]{1,64}(\?person=\d{1,18})?$/;
const REMINDER_PATHS = ['/app/log', '/app/routines'];

let listening = false;
let currentToken = null;

function note(message, error) {
  if (error) console.warn(`[push] ${message}`, error?.message ?? error);
  else console.info(`[push] ${message}`);
}

// ⚠️ Destructured from the module where it is used, never returned from an async function: a
// Capacitor plugin is a thenable Proxy, and awaiting one hangs forever (notifications.js#plugin).
async function listenForTokens(PushNotifications) {
  if (listening) return;
  listening = true;
  await PushNotifications.addListener('registration', ({ value }) => {
    currentToken = value;
    note('registered');
    registerPushDevice({ token: value, platform: nativePlatform() }).catch((error) =>
      note('could not tell the server this device’s address:', error),
    );
  });
  await PushNotifications.addListener('registrationError', (error) => note('iOS refused to register:', error));
}

// Returns true when this device is (being) registered for the signed-in login.
export async function syncPushRegistration({ ask = false } = {}) {
  if (!isNativeApp()) return false;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await listenForTokens(PushNotifications);
    let { receive } = await PushNotifications.checkPermissions();
    if (ask && (receive === 'prompt' || receive === 'prompt-with-rationale')) {
      ({ receive } = await PushNotifications.requestPermissions());
      note(`permission answered: ${receive}`);
    }
    if (receive !== 'granted') return false;
    await PushNotifications.register();
    return true;
  } catch (error) {
    note('failed:', error);
    return false;
  }
}

// Signing out: this device stops getting the login's invitations. Called while the session is still
// set (the request carries it); its answer is not waited for.
export function forgetPushRegistration() {
  if (!isNativeApp() || !currentToken) return;
  const token = currentToken;
  currentToken = null;
  forgetPushDevice(token).catch((error) => note('could not forget this device:', error));
}

// Calls onPath(path) when a notification is tapped. Returns a function that stops listening.
export function listenForPushTaps(onPath) {
  if (!isNativeApp()) return () => {};
  let stopped = false;
  let handle = null;
  import('@capacitor/push-notifications')
    .then(({ PushNotifications }) =>
      PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        const url = notification?.data?.url;
        if (stopped || typeof url !== 'string') return;
        if (!FOLLOW_PATH.test(url) && !REMINDER_PATHS.includes(url)) return;
        onPath(url);
      }),
    )
    .then((h) => {
      handle = h;
      if (stopped) handle?.remove?.();
    })
    .catch((error) => note('could not listen for taps:', error));
  return () => {
    stopped = true;
    handle?.remove?.();
  };
}

export function resetPushForTests() {
  listening = false;
  currentToken = null;
}
