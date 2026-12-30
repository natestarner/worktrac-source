import { formatDay } from '../../utils/dateRange';
import { formatActiveTime } from '../../utils/activeTime';
import { formatWhole } from '../../utils/formatSet';
import { ALL_WEEKS } from '../../utils/trendsPeriod';
import { windowDays, windowHeading } from '../shared/historyWindowCopy';
import { metricReading, metricValue } from './weeklyMetrics';

// The words Trends uses for the period picked, so the control, every card's heading and every empty state name
// it the same way. `windowStart` is the Free window's floor, null on a paid plan: Free's "All" is the window,
// and says so rather than promising years it can't show. No 12 weeks beside it: 84 days and 90 are one answer twice.

export function rangeOptions(windowStart) {
  const days = windowDays(windowStart);
  return [
    { label: '4 weeks', value: 4 },
    ...(days ? [] : [{ label: '12 weeks', value: 12 }]),
    { label: days ? `${days} days` : 'All', value: ALL_WEEKS },
  ];
}

// In a sentence or after a dot: "last 12 weeks", "since Mar 2024", "last 90 days".
export function periodWords(period, windowStart) {
  if (!period.all) return `last ${period.weeks} weeks`;
  if (windowDays(windowStart)) return windowHeading(windowStart).toLowerCase();
  return `since ${formatDay(period.from, { month: 'short', year: 'numeric' })}`;
}

export const capitalized = (words) => words.charAt(0).toUpperCase() + words.slice(1);

// How this period went against the same length of time just before it: { direction, amount, rest }, read as
// "↑ 3 more than the 12 weeks before". With nothing fair to compare with, `rest` alone: an average, or when
// they started. Fewer is said as plainly as more, and never colored as a failure.
export function comparisonWords(period, spec, unit) {
  const now = metricValue(spec, period.totals);
  const measured = spec.isWeight || Boolean(spec.toChart);
  if (!period.before) {
    if (period.firstWorkout >= period.from && period.weeksTraining <= 1) {
      return { rest: `First workout ${formatDay(period.firstWorkout)}` };
    }
    if (now === 0) return { rest: 'None in this period' };
    const average = now / period.weeksTraining;
    const said = spec.toChart
      ? formatActiveTime(Math.max(60, Math.round(average / 60) * 60))
      : metricReading(spec, Math.max(1, Math.round(average)), unit);
    return { rest: `About ${said} a week` };
  }
  const before = metricValue(spec, period.before);
  const weeksBefore = `the ${period.weeks} weeks before`;
  if (now === before) return { rest: `Same as ${weeksBefore}` };
  if (before === 0) return { rest: `None in ${weeksBefore}` };
  const difference = Math.abs(now - before);
  return {
    direction: now > before ? 'up' : 'down',
    amount: `${measured ? `${Math.max(1, Math.round((difference / before) * 100))}%` : formatWhole(difference)} ${
      now > before ? 'more' : measured ? 'less' : 'fewer'
    }`,
    rest: `than ${weeksBefore}`,
  };
}

// "2 weeks in a row", or "13+ weeks in a row" where Free can't see whether it goes back further.
export function streakWords({ currentStreakWeeks: weeks, streakMayBeLonger }) {
  return `${weeks}${streakMayBeLonger ? '+' : ''} ${weeks === 1 && !streakMayBeLonger ? 'week' : 'weeks'} in a row`;
}
