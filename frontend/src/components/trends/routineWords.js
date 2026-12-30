import { formatDay } from '../../utils/dateRange';
import { formatRestTime } from '../../utils/datetime';
import { lastWhen } from '../../utils/routineCard';
import { onlyStartedToday } from '../../utils/routineTrends';
import { headline } from './exerciseChart';
import { comparisonWords } from './periodWords';
import { WEEKLY_METRICS } from './weeklyMetrics';

// The words for a routine over time, on its row and on its page.

// A period of a routine's own times counts them as workouts do (trendsPeriod.js); here they are "times".
export const TIMES = { ...WEEKLY_METRICS.workouts, label: 'Times' };

export const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const timesText = (n) => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`);

// "yesterday", "last Mon", "last Dec 3", or "done today", which is "started today" when it was stopped early.
export function lastText({ routine, inPeriod }, now = new Date()) {
  const [{ startedAt }] = inPeriod;
  if (new Date(startedAt).toDateString() === now.toDateString()) return onlyStartedToday(routine, inPeriod, now) ? 'started today' : 'done today';
  return lastWhen(startedAt, now);
}

function pace(perWeek) {
  const often = (n) => (n <= 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
  if (perWeek >= 0.8) return `About ${often(Math.round(perWeek))} a week`;
  return `About ${often(Math.round(perWeek * 4.35))} a month`;
}

const STOPPED_AFTER_DAYS = 28;
const ENOUGH_FOR_A_PACE = 3;

// The line under the count, as periodWords.js#comparisonWords says it for all of Trends, except where that would say
// more than anybody knows: nothing here is ever "the first time", because routines were done before they were kept
// track of, and on Free there may be earlier ones (`windowStart`). Null when there is nothing to add.
export function routineComparison(period, { timesHere, windowStart }) {
  if (period.before) return comparisonWords(period, TIMES);
  if (timesHere === 1) return windowStart ? null : { rest: 'Do it again to see what changes' };
  const daysSince = (Date.parse(period.to) - Date.parse(period.lastWorkout)) / 864e5;
  if (period.all && daysSince > STOPPED_AFTER_DAYS) {
    return { rest: `${formatDay(period.firstWorkout)} to ${formatDay(period.lastWorkout)}` };
  }
  if (period.totals.workoutCount >= ENOUGH_FOR_A_PACE && (period.all || windowStart || period.firstWorkout < period.from)) {
    return { rest: pace(period.totals.workoutCount / Math.max(1, period.weeksTraining)) };
  }
  return windowStart || period.firstWorkout < period.from ? null : { rest: `Since ${formatDay(period.firstWorkout)}` };
}

// Each exercise with `words` for its row: how its headline changed, or, where the clock decides, how long it was.
export function withWords(exercises, unit, styles) {
  return exercises.map((exercise) => {
    if (!exercise.clocked) return { ...exercise, words: headline(exercise, unit, styles.get(exercise.exerciseId) ?? null) };
    const latest = exercise.points[exercise.points.length - 1];
    return { ...exercise, words: { series: [], text: `${formatRestTime(latest.bestHoldSeconds ?? 0)} last time`, note: true } };
  });
}

// "4 of 6": of the exercises still in the routine and done in it at least twice, how many went up. Null when none did:
// a zero is discouraging, and says little after two or three times.
export function upCount(rows) {
  const judged = rows.filter((row) => row.current && row.words.series.length > 1);
  const up = judged.filter((row) => row.words.better).length;
  return up > 0 ? { up, of: judged.length } : null;
}
