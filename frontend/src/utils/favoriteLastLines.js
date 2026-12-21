import { comparableValue } from './formulas';
import { formatSetSpaced } from './formatSet';
import { localeFormat } from './datetime';

// The small line under each favorite on the Log page (Duet loop 4): the best set of the last workout
// that held the exercise, and when -- "15 lb × 8 · today".
//
// Read from the History already on this device (useHistory with `fetch: false`), never a request of
// its own, so it is the same in every connectivity mode: a favorite whose last workout is not on
// the device simply has no line. "Last workout" is deriveLastSession's rule
// (exerciseSummaryFromHistory.js): History is newest first, so the first session holding the
// exercise is it. One pass for every favorite, rather than one walk of History per exercise.
//
// The best set is the one a record would rank it by (comparableValue): est. 1RM for a loaded set,
// reps at bodyweight, seconds for a hold. Ties keep the earlier set.
export function favoriteLastLines(history, exerciseIds, now = new Date()) {
  const wanted = new Set(exerciseIds.map(String));
  const lines = new Map();
  for (const session of history || []) {
    if (lines.size === wanted.size) break;
    for (const entry of session.entries || []) {
      const id = String(entry.exerciseId);
      if (!wanted.has(id) || lines.has(id) || !entry.sets?.length) continue;
      let best = entry.sets[0];
      for (const set of entry.sets) if (comparableValue(set) > comparableValue(best)) best = set;
      lines.set(id, `${formatSetSpaced(best)} · ${dayText(session.startedAt, now)}`);
    }
  }
  return lines;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function localDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

// "today", "yesterday", "Mon" within the week, "Dec 3" this year, "Dec 3, 2025" before it.
function dayText(startedAt, now) {
  const then = new Date(startedAt);
  const days = Math.round((localDay(now) - localDay(then)) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days <= 6) return localeFormat(then, { weekday: 'short' });
  if (then.getFullYear() === now.getFullYear()) return localeFormat(then, { month: 'short', day: 'numeric' });
  return localeFormat(then, { month: 'short', day: 'numeric', year: 'numeric' });
}
