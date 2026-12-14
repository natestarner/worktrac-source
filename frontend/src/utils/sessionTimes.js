import { toLocalDateStr, toLocalTimeStr } from './datetime';

// The past-session frame's End field: a time of day, read against the workout's start.
//
// One field, no second date: an end at or after the start's time is that day; an earlier one is the
// next day ("11:30 PM to 12:40 AM"), so a workout can run past midnight and never longer than a day,
// which is also the server's limit (WorkoutSessionService.MAX_EDITED_LENGTH). An empty field means
// no length: the end is the start, which is how a past workout is stored until it is given one.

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
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, hours, minutes, 0, 0).toISOString();
}
