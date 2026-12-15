import { toLocalDateStr, toLocalTimeStr } from './datetime';

// The past-session frame's End field: a time of day, read against the workout's start.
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
