import { digestedWorkouts, isoDay, localDay, mondayOf, trendsOverview } from './statsFromHistory';
import { workoutRecordExerciseIds } from './historyPrFlags';

// What the iPhone's "This week" widget needs about one person (ios/App/Shared/WeekRules.swift reads it). Every
// number is one another screen already shows: the run of weeks and the sets are Trends', a PR is an exercise
// whose workout wears a record badge in History.
//
// It holds dates, never "today" or "this week": days pass with nobody opening Huddle, and the widget works out
// what is still true. No weights, ever: a widget is on show.
const WEEKS = 12; // Week.weeksOfBars

export function widgetWeek(digests, { zone, now, windowStart = null, hiddenSessions = 0 }) {
  const today = localDay(now, zone);
  const week = mondayOf(today);
  const workouts = digests
    .flatMap((digest) => digest.workouts)
    .map((workout) => ({ id: workout.id, sets: workout.sets, day: localDay(workout.startedAt, zone) }))
    .filter(({ day }) => day <= today)
    .sort((a, b) => a.day - b.day);
  const thisWeek = workouts.filter(({ day }) => day >= week);

  const sessions = thisWeek.length ? digestedWorkouts(digests) : [];
  const records = new Set(thisWeek.flatMap(({ id }) => workoutRecordExerciseIds(sessions, id)));
  const { currentStreakWeeks, streakMayBeLonger } = trendsOverview(digests, { weeks: WEEKS, zone, now, hiddenSessions, windowStart });

  return {
    days: workouts.filter(({ day }) => day >= week - 7 * (WEEKS - 1)).map(({ day }) => isoDay(day)),
    lastWorkout: workouts.length ? isoDay(workouts[workouts.length - 1].day) : null,
    streak: currentStreakWeeks,
    streakPlus: streakMayBeLonger,
    week: isoDay(week),
    sets: thisWeek.reduce((sum, { sets }) => sum + sets, 0),
    prs: records.size,
  };
}
