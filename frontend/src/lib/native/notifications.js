// "Rest's up" as a local notification, for when the phone is locked or Huddle is in the background.
//
// The rest timer itself needs no help: it is wall-clock (UIContext's startedAt), so it is right the
// moment the app is looked at again. What the app cannot do while suspended is SAY so -- iOS freezes
// its JavaScript -- so the device is asked to say it at the time the timer would have filled.
//
// Web: every function is a no-op. Browsers have no reliable way to fire a notification from a
// suspended tab, and a web push service is not worth building for this.
//
// Failures here lose nothing: the timer, and every set logged, are untouched. A notification that
// could not be scheduled is a missing nudge, the same order of loss as a missing haptic.
import { isNativeApp } from './platform';
import { logRestAlert } from './restAlertLog';
import { speechFile } from './speech';

// Marks our notifications so cancelling never touches anything else the app might schedule later.
const REST_KIND = 'rest';
// The timed routine player's step alerts (phase 4): their own kind, so scheduling or cancelling
// one never touches a rest alert, or the other way round.
const STEP_KIND = 'step';
// A program's training days (utils/reminders.js).
const PROGRAM_KIND = 'program';

// The player's "go" beep, as a file in the app (ios/App/App/step.wav). ⚠️ A notification scheduled
// without `sound` arrives in silence, as every one here did until 2026-12-24. The silent switch still
// silences it, and nothing beeps twice: on screen a rest alert is dropped, and step alerts are cancelled.
const BEEP = 'step.wav';

// iOS keeps 64 pending local notifications per app; the rest alerts take at most one per person.
export const MAX_STEP_ALERTS = 48;

let permissionAsked = false;

// Every step and every failure is logged, under one prefix. These catches used to be silent, and the
// ask never reaching iOS (Huddle absent from Settings > Notifications on every build through 1.4.0,
// 2026-11-25) left nothing behind to say which step stopped. The console is what the simulator flows
// capture (07-rest-notification-permission.yaml) and what Safari's Web Inspector shows on a phone.
function note(message, error) {
  if (error) console.warn(`[rest-notifications] ${message}`, error?.message ?? error);
  else console.info(`[rest-notifications] ${message}`);
}

// ⚠️ Returns the MODULE, never the plugin itself. A Capacitor plugin is a Proxy that answers
// every property name with a method -- `then` included -- so returning it from an async function
// makes the promise adopt it as a thenable: JS calls `LocalNotifications.then(resolve, reject)`,
// Capacitor looks for a native method called "then", finds none, and never calls either callback.
// The await never settles, silently. That was this file's whole history until 2026-11-25: no
// permission ask, no schedule, no cancel ever reached iOS, on every build (Huddle absent from
// Settings > Notifications). Found by 07-rest-notification-permission.yaml: its console showed no
// `To Native -> LocalNotifications` call at all. Pinned by adapters.test.js's thenable mock.
async function plugin() {
  return import('@capacitor/local-notifications');
}

// Asked the first time a rest timer starts, never at launch: the question only makes sense once
// the person is resting. iOS shows the prompt once; after that this just reads the answer.
export async function ensureRestNotificationPermission() {
  if (!isNativeApp() || permissionAsked) return;
  permissionAsked = true;
  try {
    const { LocalNotifications: notifications } = await plugin();
    const { display } = await notifications.checkPermissions();
    note(`permission: ${display}`);
    if (display === 'prompt' || display === 'prompt-with-rationale') {
      const answer = await notifications.requestPermissions();
      note(`permission answered: ${answer?.display}`);
    }
  } catch (error) {
    // No permission means no nudge; the timer on screen is unaffected. Ask again at the next rest
    // rather than never again this session: a failure here is not an answer from the person.
    permissionAsked = false;
    note('failed asking for permission:', error);
  }
}

// One change at a time, in the order asked: a rest that ends must not be overtaken by the one before it.
let restWork = Promise.resolve();

// Who is resting, and when each rest is up: [{ personId, at: Date, since: epoch ms the rest began, name }].
// Replaces whatever was waiting; [] takes it all back.
//
// ⚠️ Called when a rest STARTS, never when Huddle is hidden. iOS may freeze the page moments after the phone
// locks, and this takes several trips to native: one frozen in between leaves no alert and no trace of why.
// For the same reason the new ones go in before the old ones come out. On screen the ring says it, so
// `foreground: false` has iOS drop the alert there.
export function scheduleRestNotifications(items) {
  if (!isNativeApp()) return Promise.resolve();
  restWork = restWork.then(() => replaceRestNotifications(items));
  return restWork;
}

async function replaceRestNotifications(items) {
  try {
    const { LocalNotifications: notifications } = await plugin();
    const ours = items.map((item, index) => ({
      id: restNotificationId(item.personId, index),
      title: 'Rest’s up',
      body: item.name ? `${item.name}, time for your next set.` : 'Time for your next set.',
      sound: BEEP,
      foreground: false,
      schedule: { at: item.at, allowWhileIdle: true },
      // A number, and `since`: how a set logged on the Watch meanwhile takes this back (WatchLink.swift).
      extra: { kind: REST_KIND, personId: Number(item.personId), since: item.since },
    }));
    // Without an answer yet, scheduling would have the plugin ask, and WHEN to ask is the hook's decision.
    const allowed = ours.length > 0 && (await notifications.checkPermissions()).display === 'granted';
    if (allowed) await notifications.schedule({ notifications: ours });
    await cancelPending(notifications, REST_KIND, ours.map((n) => n.id));
    // iOS's own list, not our word for it: it takes an alert and says nothing when it then drops it.
    const waiting = await waitingRests(notifications);
    note(`scheduled ${waiting.length}`);
    if (ours.length > 0) logRestAlert(allowed ? waitingText(waiting) : 'Not set: notifications are off');
    else logRestAlert('Rest over or cleared');
  } catch (error) {
    // No nudge, and nothing else lost: the timer on screen and the sets are untouched.
    note('failed scheduling:', error);
    logRestAlert(`Failed: ${error?.message ?? error}`);
  }
}

const waitingRests = async (notifications) =>
  (await notifications.getPending()).notifications.filter((n) => n.extra?.kind === REST_KIND);
const waitingText = (waiting) =>
  waiting.length === 0
    ? 'Not set: iOS has none waiting'
    : `iOS has it for ${waiting.map((n) => new Date(n.schedule?.at).toLocaleTimeString()).join(', ')}`;

// For the log only: what iOS holds as Huddle leaves the screen and comes back.
export async function noteRestAlerts(when) {
  if (!isNativeApp()) return;
  try {
    const { LocalNotifications: notifications } = await plugin();
    const waiting = await waitingRests(notifications);
    const { notifications: delivered } = await notifications.getDeliveredNotifications();
    logRestAlert(`${when}: ${waiting.length} waiting, ${delivered.filter((n) => n.extra?.kind === REST_KIND).length} shown`);
  } catch (error) {
    note('failed reading:', error);
  }
}

// The timed routine player's step alerts: one at each step change still to come while Huddle is in
// the background (phase 4), the way "Rest's up" is. items: [{ at: epoch ms, title, body, say? }].
// `personId` is whose routine it is when they do it alone. Replaces whatever step alerts were pending, so pause, skip and +30s simply schedule again.
// Failures lose nothing: the player is wall-clock and right the moment it is looked at.
export async function scheduleStepAlerts(items, personId = null) {
  if (!isNativeApp()) return;
  try {
    const { LocalNotifications: notifications } = await plugin();
    await cancelPending(notifications, STEP_KIND);
    const list = items.slice(0, MAX_STEP_ALERTS);
    const since = Date.now();
    if (list.length === 0) return;
    await notifications.schedule({
      notifications: list.map((item, index) => ({
        id: stepAlertId(index),
        title: item.title,
        body: item.body,
        // The words themselves, when it has any and they were made in time (speech.js).
        sound: (item.say && speechFile(item.say)) || BEEP,
        schedule: { at: new Date(item.at), allowWhileIdle: true },
        // `at` lets the native side clear each one as the next arrives (LiveActivityPlugin.swift).
        extra: { kind: STEP_KIND, at: item.at, ...(personId == null ? {} : { personId: Number(personId), since }) },
      })),
    });
    note(`scheduled ${list.length} step alerts`);
  } catch (error) {
    note('failed scheduling step alerts:', error);
  }
}

export async function cancelStepAlerts() {
  if (!isNativeApp()) return;
  try {
    const { LocalNotifications: notifications } = await plugin();
    await cancelPending(notifications, STEP_KIND);
    // Those already on the Lock Screen are old news once Huddle is open, and only then: "Routine
    // complete" has to wait for the person to see it.
    if (document.visibilityState !== 'visible') return;
    const { notifications: delivered } = await notifications.getDeliveredNotifications();
    const ours = delivered.filter((n) => n.extra?.kind === STEP_KIND);
    if (ours.length > 0) await notifications.removeDeliveredNotifications({ notifications: ours });
  } catch (error) {
    note('failed cancelling step alerts:', error);
  }
}

// Training days' reminders: whether this device can have them at all.
export const hasReminders = () => isNativeApp();

// Asked when somebody turns reminders on, never before. True once iOS allows them; false also when they were
// turned off in Settings, which only the person can change back.
export async function askForReminders() {
  return remindersAllowed({ ask: true });
}

export async function remindersAllowed({ ask = false } = {}) {
  if (!isNativeApp()) return false;
  try {
    const { LocalNotifications: notifications } = await plugin();
    let { display } = await notifications.checkPermissions();
    if (ask && (display === 'prompt' || display === 'prompt-with-rationale')) {
      ({ display } = await notifications.requestPermissions());
      note(`permission answered: ${display}`);
    }
    return display === 'granted';
  } catch (error) {
    note('failed asking about reminders:', error);
    return false;
  }
}

let reminderWork = Promise.resolve();

// items: utils/reminders.js#remindersFor. Replaces every reminder waiting; [] takes them all back. The new ones go in
// first, for scheduleRestNotifications' reason.
export function scheduleProgramReminders(items) {
  if (!isNativeApp()) return Promise.resolve();
  reminderWork = reminderWork.then(async () => {
    try {
      const { LocalNotifications: notifications } = await plugin();
      const allowed = items.length > 0 && (await notifications.checkPermissions()).display === 'granted';
      const ours = (allowed ? items : []).map((item, index) => ({
        id: 680_000_000 + index, // a band of its own, below the step alerts'
        title: item.title,
        body: item.body,
        sound: 'default', // no such file, so iOS plays its own: the step beep means "go"
        foreground: false,
        schedule: { at: new Date(item.at), allowWhileIdle: true },
        extra: { kind: PROGRAM_KIND, personId: Number(item.personId) },
      }));
      if (ours.length > 0) await notifications.schedule({ notifications: ours });
      await cancelPending(notifications, PROGRAM_KIND, ours.map((n) => n.id));
      note(`scheduled ${ours.length} reminders`);
    } catch (error) {
      note('failed scheduling reminders:', error);
    }
  });
  return reminderWork;
}

/** Signing out or switching household. The setting stays for that sign-in, so signing back in sets them again. */
export const clearProgramReminders = () => scheduleProgramReminders([]);

// Calls onTap(personId) when a reminder is tapped, the tap that opened Huddle included (iOS holds it until this
// listens). Returns a function that stops listening.
export function listenForReminderTaps(onTap) {
  if (!isNativeApp()) return () => {};
  let stopped = false;
  let handle = null;
  plugin()
    .then(({ LocalNotifications: notifications }) =>
      notifications.addListener('localNotificationActionPerformed', ({ notification }) => {
        if (!stopped && notification?.extra?.kind === PROGRAM_KIND) onTap(notification.extra.personId);
      }),
    )
    .then((added) => {
      if (stopped) added?.remove();
      else handle = added;
    })
    .catch((error) => note('failed listening for taps:', error));
  return () => {
    stopped = true;
    handle?.remove();
  };
}

async function cancelPending(notifications, kind, keep = []) {
  const { notifications: pending } = await notifications.getPending();
  const ours = pending.filter((n) => n.extra?.kind === kind && !keep.includes(n.id)).map((n) => ({ id: n.id }));
  if (ours.length > 0) await notifications.cancel({ notifications: ours });
}

// A band of its own, below the rest alerts' 700_000_000.
export function stepAlertId(index) {
  return 690_000_000 + index;
}

// iOS wants a 32-bit integer id. Person ids are database ids; folding them into a fixed band keeps
// ours recognisable and away from any id another feature picks.
export function restNotificationId(personId, index = 0) {
  const n = Number(personId);
  return 700_000_000 + (Number.isFinite(n) ? n % 1_000_000 : index);
}
