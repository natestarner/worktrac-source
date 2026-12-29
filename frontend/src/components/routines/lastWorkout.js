import { addDays } from '../../utils/dateRange';
import { formatShortDay, localeFormat, toLocalDateStr } from '../../utils/datetime';
import { ROUTINE_STANDARD } from '../../utils/timedSteps';
import { LOG_PATH } from '../log/searchRoute';
import { draftFromWorkout } from './workoutDraft';

// "Do it again" (Nate, 2026-12-27): the last workout of someone with no routine yet, as the first card of the Log
// page's shelf (log/ReadyMadeShelf.jsx) and on its own page (DoItAgainPage.jsx). Pure, from History as this device
// holds it, so it reads the same with no connection. Nothing is saved until Start there.

const DO_AGAIN_PREFIX = `${LOG_PATH}/again/`;

export function doItAgainPath(sessionId) {
  return `${DO_AGAIN_PREFIX}${encodeURIComponent(sessionId)}`;
}

// The workout to offer: the newest finished one, unless it was today. Somebody who has just finished isn't about
// to do the same again. `history` is newest first.
export function lastWorkout(history, now = new Date()) {
  const session = history.find((s) => s.endedAt && s.entries?.length > 0);
  return session && toLocalDateStr(session.startedAt) < toLocalDateStr(now.toISOString()) ? session : null;
}

// A workout as the routine it would become: `draft` for the builder and the save, `routine` in the shape the cards
// and the routine page draw, and how many sets were done. Null when none of its exercises is in the library any more.
export function workoutAsRoutine(session, { exerciseOf, routines = [] }) {
  const { draft: made, leftOut } = draftFromWorkout(session.entries, { exerciseOf, routines });
  if (made.rows.length === 0) return null;
  // The builder asks for a name when the exercises don't say what kind of workout it was. Start asks nothing.
  const draft = { ...made, name: made.name || 'My workout' };
  const routine = {
    id: `workout-${session.id}`,
    name: draft.name,
    routineType: ROUTINE_STANDARD,
    rounds: 1,
    exercises: draft.rows.map((row) => ({ ...row, id: `row-${row.key}`, exerciseName: exerciseOf(row.exerciseId).name })),
  };
  const sets = draft.rows.reduce((n, row) => n + (row.targetSetCount ?? 0), 0);
  return { draft, routine, leftOut, sets };
}

// "Your workout yesterday", "Your workout on Thursday" within the week, then "Your workout on Dec 3".
export function workoutWhen(startedAt, now = new Date()) {
  const day = toLocalDateStr(startedAt);
  const today = toLocalDateStr(now.toISOString());
  if (day === today) return 'Your workout today';
  if (day === addDays(today, -1)) return 'Your workout yesterday';
  if (day > addDays(today, -7)) return `Your workout on ${localeFormat(new Date(startedAt), { weekday: 'long' })}`;
  return `Your workout on ${formatShortDay(startedAt)}`;
}
