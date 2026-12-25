// Whose workouts this iPhone saves to Apple Health, and which are waiting to be saved.
//
// Worked out from History rather than from the End tap, so there is one path for every way a workout ends:
// here, on another device, on the Watch, by itself after hours, or with no signal (it reaches History once
// it syncs). Health can only be written while the phone is unlocked, and this runs when Huddle is on screen.
//
// Apple Health on a phone is one person's, so at most one person is chosen. Kept on this device, per sign-in.
const KEY_PREFIX = 'worktrac-health:';
const DAY_MS = 24 * 60 * 60 * 1000;

// The Watch's own rule (HealthWorkout.swift): shorter was a mistake.
const SHORTEST_MS = 60 * 1000;
// Older than this is left alone; what is remembered about each lasts longer, so none is taken for a new one.
const OLDEST_MS = 30 * DAY_MS;
const REMEMBERED_MS = 2 * OLDEST_MS;

const NOTHING = Object.freeze({ personId: null, since: 0, done: Object.freeze({}) });
const listeners = new Set();
// One object per stored value, so React sees a change only when there is one.
let last = { key: null, raw: null, value: NOTHING };

const keyFor = (login) => `${KEY_PREFIX}${login}`;

export const healthLogin = (account, user) => `${account?.id}:${user?.id}`;

/** { personId, since, done }: `personId` is null while it is off. */
export function readHealthSaving(login) {
  const key = keyFor(login);
  let raw = null;
  let value = NOTHING;
  try {
    raw = localStorage.getItem(key);
    if (last.key === key && last.raw === raw) return last.value;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') value = { ...NOTHING, ...parsed };
  } catch {
    // No storage, or unreadable: off, which saves nothing and is said on the settings page.
  }
  last = { key, raw, value };
  return value;
}

function write(login, value) {
  try {
    localStorage.setItem(keyFor(login), JSON.stringify(value));
  } catch {
    // Not remembered. Saving a workout again replaces it, so the worst case is saving it again.
  }
  listeners.forEach((listener) => listener());
}

export function onHealthSavingChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `personId`, or null to turn it off. Only workouts that end from now on are saved. */
export function chooseHealthPerson(login, personId, now = Date.now()) {
  write(login, { ...readHealthSaving(login), personId, since: now });
}

/** `result`: 'saved' or 'onWatch', as saveToHealth answers. */
export function noteInHealth(login, workout, result, now = Date.now()) {
  const held = readHealthSaving(login);
  const done = Object.fromEntries(Object.entries(held.done).filter(([, d]) => now - d.to < REMEMBERED_MS));
  done[workout.sessionId] = { from: workout.from, to: workout.to, ...(result === 'onWatch' ? { onWatch: true } : {}) };
  write(login, { ...held, done });
}

/** The workouts to save now, oldest first: finished ones, and ones whose time was changed since. */
export function workoutsForHealth({ since, done }, history, now = Date.now()) {
  return history
    .filter((s) => s.endedAt && !s.manual)
    .map((s) => ({ sessionId: s.id, from: Date.parse(s.startedAt), to: Date.parse(s.endedAt) }))
    .filter(({ sessionId, from, to }) => {
      if (!(to - from >= SHORTEST_MS) || now - to > OLDEST_MS) return false;
      const before = done[sessionId];
      if (!before) return to >= since;
      return !before.onWatch && (before.from !== from || before.to !== to);
    })
    .sort((a, b) => a.to - b.to);
}
