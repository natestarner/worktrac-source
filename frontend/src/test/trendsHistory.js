import { digestSessions, isoDay, localDay } from '../utils/statsFromHistory';

// A few weeks of workouts for the Trends tests, written as how many days ago each was. Today is Saturday Dec 26 2026,
// at noon where the test runs, so the week in progress began on Monday Dec 21 (day 5).
export const NOW = new Date(2026, 11, 26, 12).getTime();
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const dayAgo = (days) => isoDay(localDay(NOW, ZONE) - days);

export const CATALOG = [
  { id: 1, name: 'Bench Press', primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] },
  { id: 2, name: 'Calf Raise', primaryMuscles: ['calves'], secondaryMuscles: [] },
  { id: 3, name: 'Pull-up', primaryMuscles: ['lats'], secondaryMuscles: ['biceps'] },
  { id: 4, name: 'Plank', primaryMuscles: ['abs'], secondaryMuscles: [], trackingType: 'duration' },
  { id: 5, name: 'Run', primaryMuscles: ['quads'], secondaryMuscles: [], countsTowardMuscles: false, trackingType: 'duration', distanceStyle: 'pace' },
];

export const lift = (weight, reps) => ({ weight, reps, durationSeconds: null, unit: 'lb' });
export const hold = (durationSeconds, weight = 0) => ({ weight, reps: 0, durationSeconds, unit: 'lb' });
export const run = (distance, durationSeconds) => ({ ...hold(durationSeconds), distance, distanceUnit: 'mi' });

// { 5: { 1: [lift(135, 8)], 4: { sets: [hold(60)], note: 'Steady' } } }: five days ago, bench and a plank.
export const digestsOf = (log) => [digestSessions(sessionsOf(log))];

// The same as workouts, newest first, as History has them. `runs` are the routines done, by the same days ago:
// { 5: [routineRun(3, 'Push Day')] }.
export function sessionsOf(log, runs = {}) {
  const sessions = Object.entries(log).map(([ago, entries]) => {
    const at = new Date(NOW);
    at.setDate(at.getDate() - ago);
    return {
      id: 1000 - Number(ago),
      startedAt: at.toISOString(),
      entries: Object.entries(entries).map(([id, done]) => ({
        exerciseId: Number(id),
        exerciseName: CATALOG.find((e) => e.id === Number(id)).name,
        sets: done.sets ?? done,
        note: done.note ?? null,
      })),
      runs: runs[ago] ?? [],
    };
  });
  return sessions.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}

// HistoryRunDto: without `parts`, every set of the workout was done in it.
export const routineRun = (routineId, routineName, { seconds = 2400, parts = null } = {}) => ({ routineId, routineName, seconds, parts });

// `entries(day)` every `step` days, from `from` days ago to `to`.
export function every(step, from, to, entries) {
  const log = {};
  for (let day = from; day >= to; day -= step) log[day] = entries(day);
  return log;
}

// What useStatsFromHistory answers once History is here.
export const statsReady = (log, historyWindow = null, runs = {}) => ({
  digests: digestsOf(log),
  history: sessionsOf(log, runs),
  live: null,
  status: 'ready',
  historyWindow,
  isFetching: false,
  isPaused: false,
  isError: false,
  updatedAt: NOW,
});
