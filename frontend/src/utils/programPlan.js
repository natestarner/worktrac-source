// Where somebody is in a program: what's next, what's done, and about when they will finish.
//
// ⚠️ THE ONE PLACE THAT DECIDES IT. The server keeps facts (what was done, skipped, undone, and every jump to a
// week) and never says what is next, so another way of choosing (set dates, any order, a shared calendar) is a
// change to this file and nobody's program needs converting. Screens read `planOf`'s answer and work nothing
// out themselves. Pure: no clock, no cache, no connectivity.
//
// Today's rule: in order, at your own pace. Next is the first workout not done or skipped, from where they last
// jumped to. Any workout can be done early, a missed day changes nothing, and training days only say WHICH day
// the next one falls on.

import { toLocalDateStr } from './datetime';

export const ENTRY = { DONE: 'DONE', SKIPPED: 'SKIPPED', UNDONE: 'UNDONE', GO_TO: 'GO_TO' };
export const DONE = 'done';
export const SKIPPED = 'skipped';

// Monday is 1, Sunday 64 (ProgramPerson.java's bits).
export const WEEKDAYS = [
  { bit: 1, letter: 'M', short: 'Mon', name: 'Monday' },
  { bit: 2, letter: 'T', short: 'Tue', name: 'Tuesday' },
  { bit: 4, letter: 'W', short: 'Wed', name: 'Wednesday' },
  { bit: 8, letter: 'T', short: 'Thu', name: 'Thursday' },
  { bit: 16, letter: 'F', short: 'Fri', name: 'Friday' },
  { bit: 32, letter: 'S', short: 'Sat', name: 'Saturday' },
  { bit: 64, letter: 'S', short: 'Sun', name: 'Sunday' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const AWAY_DAYS = 14;

const slotKey = (lap, workoutId) => `${lap}:${workoutId}`;
const placeOf = (lap, week, weeks) => (lap - 1) * weeks + week;

// What the server holds with what is still waiting to sync (or being sent), oldest first. One entry per key, so
// a write that has landed while it is still in the queue counts once.
export function withQueuedEntries(entries, queued) {
  const seen = new Set();
  return [...(entries ?? []), ...(queued ?? [])]
    .filter((e) => !seen.has(e.key) && seen.add(e.key))
    .map((e, order) => ({ e, order, at: Date.parse(e.happenedAt) }))
    .sort((a, b) => a.at - b.at || a.order - b.order)
    .map(({ e }) => e);
}

// For the server, with a run's sets: which workout it was started from, whose own numbers it then aims for, and the
// week it is there, which History keeps. `run.program` is lib/programEntries.js#runSlot; one kept on this device
// from before it knew the week says none, and the server takes the workout's own.
export const programWorkoutOf = (run) =>
  run?.program ? { programWorkoutId: run.program.workoutId, ...(run.program.weekNumber ? { programWeek: run.program.weekNumber } : {}) } : {};

// How many weeks the program has written down (each is done `timesAround` times).
export function weeksIn(program) {
  return program.workouts.reduce((most, w) => Math.max(most, w.week), 0);
}

/**
 * @param program a program from the list (ProgramDto), `mine` included; a program nobody has started reads as at
 *                its beginning
 * @returns {{
 *   programId, weeks: Array<{number, lap, week, name, note, slots, done, skipped, left}>, every week in order, each time around
 *   next: slot|null, current: the week `next` is in|null, done, left, total, finished, lastAt,
 *   removed: what was done in workouts the program no longer has
 * }} a slot is { lap, week, weekNumber, place, of, workout, state: null|'done'|'skipped', entry }
 */
export function planOf(program) {
  const perLap = weeksIn(program);
  const byWeek = new Map();
  const words = new Map((program.weeks ?? []).map((w) => [w.week, w]));
  for (const workout of program.workouts) byWeek.set(workout.week, [...(byWeek.get(workout.week) ?? []), workout]);

  // An entry names its workout, never its week, and a workout can have moved since. One since removed counts from
  // the start of its time around.
  const weekOf = new Map(program.workouts.map((w) => [w.id, w.week]));
  const placeHeld = (e) => placeOf(e.lap, weekOf.get(e.workoutId) ?? 1, perLap);

  // The facts, folded: what stands at each slot, and where they last jumped to.
  let from = 1;
  let states = new Map();
  let lastAt = null;
  for (const e of program.mine?.entries ?? []) {
    lastAt = e.happenedAt;
    if (e.kind === ENTRY.GO_TO) {
      from = placeOf(e.lap, e.week, perLap);
      states = new Map([...states].filter(([, held]) => placeHeld(held) < from));
    } else if (e.kind === ENTRY.UNDONE) {
      states.delete(slotKey(e.lap, e.workoutId));
    } else if (e.kind !== ENTRY.SKIPPED || states.get(slotKey(e.lap, e.workoutId))?.kind !== ENTRY.DONE) {
      // Skipped on a screen that didn't know it was done: what was done stands (Nate, 2027-01-01).
      states.set(slotKey(e.lap, e.workoutId), e);
    }
  }

  // The week they jumped to can be gone with nothing after it: then they are in the last one.
  const start = Math.min(from, placeOf(program.timesAround, perLap, perLap));

  const weeks = [];
  for (let lap = 1; lap <= program.timesAround; lap += 1) {
    for (let week = 1; week <= perLap; week += 1) {
      const number = placeOf(lap, week, perLap);
      const workouts = byWeek.get(week) ?? [];
      const slots = workouts.map((workout, i) => {
        const entry = states.get(slotKey(lap, workout.id)) ?? null;
        states.delete(slotKey(lap, workout.id));
        const state = entry && (entry.kind === ENTRY.DONE ? DONE : SKIPPED);
        return { lap, week, weekNumber: number, place: i + 1, of: workouts.length, workout, state, entry };
      });
      const open = slots.filter((s) => !s.state);
      weeks.push({
        number,
        lap,
        week,
        name: words.get(week)?.name ?? null,
        note: words.get(week)?.note ?? null,
        slots,
        done: slots.filter((s) => s.state === DONE).length,
        skipped: slots.filter((s) => s.state === SKIPPED).length,
        // Weeks jumped over are left out, not left to do.
        left: number < start ? 0 : open.length,
      });
    }
  }
  // Done in a workout the program no longer has: it still counts, though no week lists it.
  const removed = [...states.values()].filter((e) => e.kind === ENTRY.DONE);

  const done = removed.length + weeks.reduce((sum, w) => sum + w.done, 0);
  const left = weeks.reduce((sum, w) => sum + w.left, 0);
  const current = weeks.find((w) => w.left > 0) ?? null;
  const next = current?.slots.find((s) => !s.state) ?? null;
  return { programId: program.id, weeks, next, current, done, left, total: done + left, finished: left === 0, lastAt, removed };
}

// What doing a workout with somebody counts as for a person it isn't next for (Nate, 2027-01-01: who started the
// program and missed a workout still gets today's, and the missed one stays next): their first one of that routine not
// done yet, never later than the one the other started, nor in a week they jumped over. The same one counts though
// they had skipped it. Null when there is none. `started` is lib/programEntries.js#runSlot, from the same program.
export function workoutTogether(plan, started, routineId) {
  const slots = plan.weeks.flatMap((week) => week.slots.map((slot) => ({ slot, left: week.left > 0 })));
  const at = slots.findIndex(({ slot }) => slot.lap === started.lap && slot.workout.id === started.workoutId);
  const theirs = slots.slice(0, at + 1).filter(({ slot }) => String(slot.workout.routineId) === String(routineId));
  const same = theirs.find(({ slot }) => slot === slots[at].slot)?.slot;
  return theirs.find(({ slot, left }) => left && !slot.state)?.slot ?? (same?.state === SKIPPED ? same : null);
}

// The program this person is doing. Two at once can only come from two devices starting one each: the latest.
export function activeProgram(programs) {
  return (programs ?? [])
    .filter((p) => p.mine && !p.mine.endedAt)
    .reduce((best, p) => (!best || Date.parse(p.mine.startedAt) > Date.parse(best.mine.startedAt) ? p : best), null);
}

const midday = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
const plusDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12);
export const weekdayOf = (date) => WEEKDAYS[(date.getDay() + 6) % 7];
const isTraining = (days, date) => (days & weekdayOf(date).bit) !== 0;

// The day the next workout falls on, or null with no training days. Today, if it is one of them and nothing in
// the program was done today. Never a day that has passed: nothing is ever late.
export function nextDay(program, now = new Date()) {
  const days = program.mine?.trainingDays;
  if (!days) return null;
  const today = toLocalDateStr(now);
  const doneToday = (program.mine.entries ?? []).some((e) => e.kind === ENTRY.DONE && toLocalDateStr(e.happenedAt) === today);
  let day = doneToday ? plusDays(now, 1) : midday(now);
  while (!isTraining(days, day)) day = plusDays(day, 1);
  return day;
}

// The training days from the next one on, `within` days from now.
export function trainingDaysAhead(program, now, within) {
  const first = nextDay(program, now);
  const days = [];
  if (!first) return days;
  for (let i = 0; i < within; i += 1) {
    const day = plusDays(now, i);
    if (day >= first && isTraining(program.mine.trainingDays, day)) days.push(day);
  }
  return days;
}

// About when `left` workouts are done, one each training day from `first`.
export function finishDay(days, left, first) {
  if (!days || !left) return null;
  let day = midday(first);
  let remaining = left;
  for (;;) {
    if (isTraining(days, day)) remaining -= 1;
    if (remaining <= 0) return day;
    day = plusDays(day, 1);
  }
}

export function trainingDayCount(days) {
  return WEEKDAYS.filter((d) => (days & d.bit) !== 0).length;
}

// Whole weeks for `left` workouts at this many a week.
export function weeksNeeded(left, perWeek) {
  return Math.ceil(left / perWeek);
}

// "Two weeks away": how many whole weeks since they last did anything in it, once it is two. Null otherwise, and
// before the first workout, when there is no week to repeat.
export function weeksAway(plan, now = Date.now()) {
  if (!plan.lastAt || !plan.next || plan.done === 0) return null;
  const days = Math.floor((now - Date.parse(plan.lastAt)) / DAY_MS);
  return days >= AWAY_DAYS ? Math.floor(days / 7) : null;
}
