import { toLocalDateStr, toLocalTimeStr } from './datetime';

// The End field of a past workout's Date and time sheet: a time of day, read against the workout's start.
//
// One field, no second date: an end at or after the start's time is that day; an earlier one is the
// next day ("11:30 PM to 12:40 AM") when that makes the workout NEXT_DAY_LIMIT or shorter. Further
// back than that it is a slip, not a workout past midnight ("6:00 PM to 5:50 PM" read as 23 hours 50
// minutes; Duet, 2026-12-14), so it stays that day and the server refuses it: "A workout can't end
// before it starts." An empty field means no length: the end is the start, which is how a past
// workout is stored until it is given one.

// How long a workout that runs past midnight may be, read from an earlier End time.
export const NEXT_DAY_LIMIT_MS = 12 * 60 * 60 * 1000;

const MINUTE_MS = 60 * 1000;

// What the field shows for a workout: its end's time of day, or empty when it has no length.
// A workout still going (endedAt null) has no end to show either.
export function endFieldValue(session) {
  if (!session?.endedAt || session.endedAt === session.startedAt) return '';
  return toLocalTimeStr(session.endedAt);
}

// Whether the end falls on a later day than the start, for the field's "next day" note.
export function endsNextDay(session) {
  if (!session?.endedAt || session.endedAt === session.startedAt) return false;
  return toLocalDateStr(session.endedAt) !== toLocalDateStr(session.startedAt);
}

// The instant an End field value names, or null when the value is not a time. `''` is the start
// itself (no length). The start may carry seconds; a time in the start's own minute is the start,
// never a day later.
export function endIsoFor(startedAt, timeStr) {
  if (timeStr === '') return startedAt;
  const match = /^(\d{1,2}):(\d{2})/.exec(String(timeStr ?? ''));
  if (!match) return null;
  const start = new Date(startedAt);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const sameDay = new Date(start.getFullYear(), start.getMonth(), start.getDate(), hours, minutes, 0, 0);
  const startMinute = Math.floor(start.getTime() / MINUTE_MS) * MINUTE_MS;
  if (sameDay.getTime() === startMinute) return startedAt;
  if (sameDay.getTime() > startMinute) return sameDay.toISOString();
  // The day after by the calendar, not +24h, so a DST change overnight doesn't move it an hour.
  const nextDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, hours, minutes, 0, 0);
  return (nextDay.getTime() - startMinute <= NEXT_DAY_LIMIT_MS ? nextDay : sameDay).toISOString();
}

// The server's refusals for a new start (WorkoutSessionService#editSession): the start itself, and
// the end it carries along, since a move keeps the workout's length.
export function startProblem(session, startIso, nowMs) {
  const start = new Date(startIso).getTime();
  if (start > nowMs) return "A workout can't start in the future.";
  if (session.endedAt != null) {
    const movedEnd = new Date(session.endedAt).getTime() + (start - new Date(session.startedAt).getTime());
    if (movedEnd > nowMs) return "A workout can't end in the future.";
  }
  return null;
}

// The server's refusals for a new end (WorkoutSessionService#checkedEnd).
export function endProblem(session, endIso, nowMs) {
  const end = new Date(endIso).getTime();
  const start = new Date(session.startedAt).getTime();
  if (end < start) return "A workout can't end before it starts.";
  if (end > nowMs) return "A workout can't end in the future.";
  if (end - start > MAX_LENGTH_MS) return "A workout can't be longer than 24 hours.";
  return null;
}

// WorkoutSessionService.MAX_EDITED_LENGTH.
export const MAX_LENGTH_MS = 24 * 60 * 60 * 1000;
