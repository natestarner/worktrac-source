import { exerciseTrend, isoDay, localDay, mondayOf } from './statsFromHistory';
import { MUSCLES, exerciseMuscles, muscleByCode } from './muscles';

// "Worth a look" on Trends: plain facts somebody would only find by scrolling. Two kinds, one line each at most:
//
//   level   a lift trained steadily whose best has not moved for a while
//   muscle  a muscle that is usually trained and has had nothing for a few weeks
//
// Facts, never advice, and never a nag (Nate, 2026-12-26). So a line needs steady training behind it, a break
// is never held against anyone, and every line goes away by itself: a muscle left alone for two months, or a
// lift held level for half a year, is a choice, and the card stops mentioning it. New records are not here:
// the PRs tab has them. docs/architecture/trends-reference.md, "Worth a look".

const WEEK = 7;
// Nothing at all while someone is away, and nothing about the time they were away.
export const AWAY_DAYS = 10;
export const BREAK_DAYS = 14;

export const LEVEL = {
  minDays: 8 * WEEK, maxDays: 26 * WEEK, // how long the best has stood
  minWorkouts: 8, // workouts of it in that time
  gapDays: 21, // a gap in the exercise itself starts the count again
  recentDays: 14, // still being trained
  near: 0.9, // three in four of those workouts, and the last few, are near the best: a light block is not "level"
  drift: 0.05, // and the last few are where the stretch began: climbing back is not "level" either
};
export const MUSCLE = {
  minDays: 3 * WEEK, maxDays: 8 * WEEK,
  lookBack: 12 * WEEK, // what "usually trained" is judged on: the weeks up to the last time
  minWeeks: 4, share: 0.5,
};

const ALL_WEEKS = 260;
const dayOf = (iso) => Date.parse(iso) / 864e5;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// The first day after the last gap of `gap` days or more.
function sinceLastGap(days, gap) {
  let start = days[0];
  for (let i = 1; i < days.length; i += 1) if (days[i] - days[i - 1] >= gap) start = days[i];
  return start;
}

function levelLift(digests, byId, { today, back, zone, now, windowStart }) {
  const names = new Map();
  for (const digest of digests) for (const [id, ex] of digest.exercises) names.set(id, ex.name);
  let found = null;
  for (const [exerciseId, name] of names) {
    if (byId.get(String(exerciseId))?.countsTowardMuscles === false) continue; // stretches and cardio
    const points = exerciseTrend(digests, exerciseId, { weeks: ALL_WEEKS, zone, now, windowStart });
    if (points.length < LEVEL.minWorkouts || points[0].volumeKind === 'seconds') continue; // holds
    if (points[0].est1rmLb == null) continue; // an assisted machine, which has no estimate to stay level
    // Not findLast or at(-1): iOS has them only since 15.4, and the app supports 15.0.
    // Where any of it was done with weight, the best set has weight on it.
    const withWeight = points.some((p) => p.weightLb > 0);
    const best = points.reduce((found, p) => (p.isPr && (!withWeight || p.weightLb > 0) ? p : found), null);
    if (!best) continue;
    const days = points.map((p) => dayOf(p.date));
    const from = Math.max(dayOf(best.date), sinceLastGap(days, LEVEL.gapDays), back);
    const stretch = points.filter((p) => dayOf(p.date) >= from);
    const span = today - from;
    if (span < LEVEL.minDays || span >= LEVEL.maxDays) continue;
    if (stretch.length < LEVEL.minWorkouts || today - days[days.length - 1] > LEVEL.recentDays) continue;
    const values = stretch.map((p) => p.est1rmLb); // a rep count on a bodyweight move, where one rep is never a change
    const recent = median(values.slice(-4));
    const near = Math.min(LEVEL.near * best.est1rmLb, best.est1rmLb - 1);
    if (recent < near || values.filter((v) => v >= near).length < 0.75 * values.length) continue;
    if (Math.abs(recent - median(values.slice(0, 4))) > Math.max(LEVEL.drift * best.est1rmLb, 1)) continue;
    const line = { kind: 'level', exerciseId, name, weeks: Math.floor(span / WEEK), best, workouts: stretch.length };
    if (!found || line.workouts > found.workouts || (line.workouts === found.workouts && line.weeks > found.weeks)) found = line;
  }
  return found;
}

function restedMuscle(digests, byId, { today, back, zone }) {
  const touched = new Map(); // muscle -> the last day anything worked it, helping counts
  const mainWeeks = new Map(); // muscle -> the days it was the main one
  const trained = new Set();
  for (const digest of digests) {
    for (const [exerciseId, ex] of digest.exercises) {
      const row = byId.get(String(exerciseId));
      const { primary, secondary } = exerciseMuscles(row);
      for (const point of ex.sessions) {
        const day = localDay(point.session.startedAt, zone);
        if (day > today) continue;
        trained.add(mondayOf(day));
        for (const code of [...primary, ...secondary]) touched.set(code, Math.max(touched.get(code) ?? 0, day));
        if (row?.countsTowardMuscles === false) continue;
        for (const code of primary) {
          if (!mainWeeks.has(code)) mainWeeks.set(code, []);
          mainWeeks.get(code).push(day);
        }
      }
    }
  }
  let found = null;
  for (const { code, name } of MUSCLES) {
    const last = touched.get(code);
    if (!muscleByCode(code).counted || !mainWeeks.has(code)) continue;
    if (today - Math.max(last, back) < MUSCLE.minDays || today - last >= MUSCLE.maxDays) continue;
    const from = last - MUSCLE.lookBack;
    const weeks = new Set(mainWeeks.get(code).filter((d) => d > from).map(mondayOf)).size;
    const could = [...trained].filter((w) => w >= mondayOf(from + 1) && w <= mondayOf(last)).length;
    if (weeks < MUSCLE.minWeeks || weeks < MUSCLE.share * could) continue;
    const line = { kind: 'muscle', code, name, weeks: Math.floor((today - last) / WEEK), lastDate: isoDay(last), trainedWeeks: weeks };
    if (!found || weeks > found.trainedWeeks) found = line;
  }
  return found;
}

export function worthALook(digests, catalog, { zone, now, windowStart = null }) {
  if (!Array.isArray(catalog)) return [];
  const today = localDay(now, zone);
  const days = [...new Set(digests.flatMap((d) => d.workouts.map((w) => localDay(w.startedAt, zone))))]
    .filter((d) => d <= today)
    .sort((a, b) => a - b);
  if (days.length === 0 || today - days[days.length - 1] >= AWAY_DAYS) return [];
  const back = sinceLastGap(days, BREAK_DAYS);
  const byId = new Map(catalog.map((e) => [String(e.id), e]));
  const at = { today, back, zone, now, windowStart };
  return [levelLift(digests, byId, at), restedMuscle(digests, byId, at)].filter(Boolean);
}
