import { isoDay, localDay, mondayOf, trendsRange } from './statsFromHistory';

// What the top of Trends shows for the period picked (4 weeks, 12 weeks, All): its totals, the same length of
// time just before it, and the bars. Read off the History digests like every other number there, so it works
// with no signal by the same code.
//
// The totals carry the weekly rows' field names (`workoutCount`, `totalVolumeLb`, …), so one metric spec
// (components/trends/weeklyMetrics.js) reads the total, the period before and a bar alike.

export const ALL_WEEKS = 260;
// Past this many weeks of bars, "All" is drawn by month: a phone can't tell more of them apart.
const MAX_WEEK_BARS = 26;
const DAY_MS = 864e5;
const E7 = 1e7; // workouts carry pounds x 1e7, so sums are exact (statsFromHistory.js)

const none = () => ({ workoutCount: 0, load: 0, totalSets: 0, totalReps: 0, totalHoldSeconds: 0 });

function add(sum, workout) {
  sum.workoutCount += 1;
  sum.load += workout.load;
  sum.totalSets += workout.sets;
  sum.totalReps += workout.reps;
  sum.totalHoldSeconds += workout.hold;
}

const finished = ({ load, ...sum }) => ({ ...sum, totalVolumeLb: load / E7 });

function bucket(map, key) {
  if (!map.has(key)) map.set(key, none());
  return map.get(key);
}

const monthOf = (day) => {
  const date = new Date(day * DAY_MS);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};
const firstOfMonth = (month) => Date.UTC(Math.floor(month / 12), month % 12, 1) / DAY_MS;

// The longest run of weeks with a workout in each, and the last day of it. A tie is the later run.
function longestRun(weeks) {
  let best = 0;
  let end = null;
  let run = 0;
  weeks.forEach((week, i) => {
    run = i > 0 && week === weeks[i - 1] + 7 ? run + 1 : 1;
    if (run >= best) {
      best = run;
      end = week + 6;
    }
  });
  return { weeks: best, end: end == null ? null : isoDay(end) };
}

// `windowStart` is the Free window's floor, null on a paid plan. Days in the answer are 'yyyy-mm-dd'.
export function trendsPeriod(digests, { weeks, zone, now, windowStart = null }) {
  const { today, currentWeek, rangeStart } = trendsRange({ weeks, zone, now });
  const all = weeks === ALL_WEEKS;
  const span = weeks * 7;
  const workouts = digests
    .flatMap((digest) => digest.workouts.map((workout) => ({ workout, day: localDay(workout.startedAt, zone) })))
    .filter(({ day }) => day <= today);
  const days = workouts.map(({ day }) => day);
  const first = days.reduce((a, b) => Math.min(a, b), today);
  const last = days.reduce((a, b) => Math.max(a, b), -Infinity);
  // All starts at the first workout, not five empty years ago.
  const from = all ? Math.max(rangeStart, first) : rangeStart;

  const totals = none();
  const before = none();
  const byWeek = new Map();
  const byMonth = new Map();
  for (const { workout, day } of workouts) {
    if (day >= from) add(totals, workout);
    // The same days of the period before, so a week that has only begun isn't measured against a whole one.
    if (!all && day >= from - span && day <= today - span) add(before, workout);
    add(bucket(byWeek, mondayOf(day)), workout);
    add(bucket(byMonth, monthOf(day)), workout);
  }

  // Compared only where that earlier time is all here: they were already training, and Free can see it.
  const floor = windowStart ? localDay(windowStart, zone) : -Infinity;
  const comparable = !all && from - span >= floor && first <= from - span + 6;

  const weekCount = all ? (currentWeek - mondayOf(from)) / 7 + 1 : weeks;
  const monthly = all && weekCount > MAX_WEEK_BARS;
  const bars = [];
  if (monthly) {
    for (let month = monthOf(from); month <= monthOf(today); month += 1) {
      const sum = finished(byMonth.get(month) ?? none());
      bars.push({ from: isoDay(firstOfMonth(month)), to: isoDay(Math.min(today, firstOfMonth(month + 1) - 1)), ...sum });
    }
  } else {
    // More weeks than are in view: changing the period slides and zooms the one strip (ActivityBars).
    const start = Math.max(currentWeek - 51 * 7, Math.min(mondayOf(first), currentWeek - (MAX_WEEK_BARS - 1) * 7));
    for (let week = start; week <= currentWeek; week += 7) {
      bars.push({ from: isoDay(week), to: isoDay(Math.min(today, week + 6)), ...finished(byWeek.get(week) ?? none()) });
    }
  }

  return {
    weeks,
    all,
    from: isoDay(from),
    to: isoDay(today),
    firstWorkout: days.length ? isoDay(first) : null,
    lastWorkout: days.length ? isoDay(last) : null,
    totals: finished(totals),
    before: comparable ? finished(before) : null,
    // How long that is in weeks: the week under way is only as far along as today, there as here.
    weeksBefore: (today - from + 1) / 7,
    // How many weeks of it they have been training: what an average is over.
    weeksTraining: (today - mondayOf(Math.max(first, from)) + 1) / 7,
    monthly,
    bars,
    barsInView: monthly ? bars.length : Math.min(bars.length, Math.max(weekCount, 4)),
    lastTrainedWeek: days.length ? isoDay(mondayOf(last)) : null,
    longestStreak: longestRun([...byWeek.keys()].sort((a, b) => a - b)),
  };
}
