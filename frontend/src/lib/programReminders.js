// Who this device reminds on their training days, and at what time: { [personId]: 'HH:MM' }. Off for everyone
// until they turn it on. A setting of the device, per sign-in, like Apple Health's (lib/healthSaving.js): a phone
// and an iPad both reminding somebody would say it twice.
//
// The person's, not the program's: a stopped or finished program reminds nobody (utils/reminders.js), and the
// next one picks up where they left it.
const KEY_PREFIX = 'worktrac-program-reminders:';
export const DEFAULT_REMINDER = '07:00';

const NONE = Object.freeze({});
const listeners = new Set();
// One object per stored value, so React sees a change only when there is one.
let last = { key: null, raw: null, value: NONE };

export const isTimeOfDay = (time) => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

export function readReminders(login) {
  const key = `${KEY_PREFIX}${login}`;
  let raw = null;
  let value = NONE;
  try {
    raw = localStorage.getItem(key);
    if (last.key === key && last.raw === raw) return last.value;
    value = Object.fromEntries(Object.entries(JSON.parse(raw) ?? {}).filter(([, time]) => isTimeOfDay(time)));
  } catch {
    // No storage, or unreadable: off, which is what the switch then shows.
  }
  last = { key, raw, value };
  return value;
}

/** `time` 'HH:MM', or null to turn them off. */
export function setReminder(login, personIds, time) {
  const held = { ...readReminders(login) };
  for (const id of personIds) {
    if (isTimeOfDay(time)) held[id] = time;
    else delete held[id];
  }
  try {
    localStorage.setItem(`${KEY_PREFIX}${login}`, JSON.stringify(held));
  } catch {
    // Not kept, so not reminded: the switch reads what is stored and shows it off.
  }
  listeners.forEach((listener) => listener());
}

export function onRemindersChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
