import { digestedWorkouts, exerciseTrend, trendsOverview, workoutExercises } from './statsFromHistory';
import { workoutRecordExerciseIds } from './historyPrFlags';
import { formatDateLabel } from './datetime';

// The one line of encouragement at the top of the end-workout sheet: the single best thing that is
// TRUE about the workout just ended, or null.
//
// ## Nothing here measures anything
//
// Every number is read from folds other screens already use: a record is whatever the set's badge
// says (historyPrFlags.js#workoutRecordExerciseIds -- the fold behind History's badges and the Log
// rows, which shares its maths with the "New PR!" celebration), and a rise, a week or a streak is
// the PRs board's and Trends' fold (statsFromHistory.js -- exerciseTrend's comparable best,
// trendsOverview's weeks and streak). So the sheet can never disagree with those screens, and there
// is no second implementation of a record or a week to drift. This file only CHOOSES among their
// answers and words the choice.
//
// Records come from the badges' fold, not exerciseTrend's `isPr`, since 2a's test pass: `isPr` is
// the comparable best only, across workouts only, so a top-weight record, a session-volume record
// or a second set beating the first on a first workout got "New PR!" mid-workout and no line at
// the end (Bench showed it during a routine; its end screen listed only Plank).
//
// ## In order, the first that is true wins
//
//   1. A new best today: any record its badges show -- est. 1RM (or reps, or seconds held), top
//      weight, session volume (a first-ever set is a baseline, not a record -- the PR celebration's
//      rule).
//   2. An exercise done today is up on its earliest workout in History: "up 7% since Oct 3". A
//      percentage of the exercise's own comparable best (est. 1RM loaded, reps bodyweight, seconds
//      held), so it needs no unit and reads the same for a squat, a pull-up and a plank. Only like with
//      like: a pull-up day is reps and a weighted one pounds, so each is held to the first of its own. Never
//      a run with a distance, whose longer time may just be slower: its records are distance and pace. Dated
//      rather than "since your first workout", because on Free History stops at the window and the
//      earliest workout ON THE DEVICE may not be the first.
//   3. The most workouts in a week yet (needing an earlier trained week to beat, and no week hidden behind
//      the Free window that might beat it), then a streak of two or more weeks.
//   4. A neutral count: "2nd workout this week." Never a drop, never invented praise.
//
// The first workout ever gets its own line instead: there is nothing to compare against, so it
// names the starting point. Claimed only when History is on the device AND nothing is hidden
// behind the Free window -- otherwise "first" might be false.
//
// ## Computed at the End tap, never after
//
// EndWorkoutSheet calls this while it asks "End this workout?", while the workout is still live and
// its unsynced sets are still folded in (useStatsFromHistory's `live`), and captures the answer at
// the End tap. After the End they are not: a finished workout's queued sets leave the live fold,
// and History has not got them yet, so computing it then would miss the very workout it describes
// -- in every degraded mode. The same reason the recap's numbers are captured at the tap.
//
// `ready` is useStatsFromHistory's status === 'ready'. Anything else means History is not on this
// device, and every comparison above would be against nothing: return null and the sheet shows the
// numbers alone.

const ALL_WEEKS = 260;
const MIN_GAIN = 0.01;

// A headline is its sentence and, optionally, the words in it the card lights up in the mark's amber
// (`emphasis`, always a substring of `text`). Words, not markup: EndWorkoutSheet does the splitting,
// so this stays plain data a test can compare.
function line(text, emphasis = null) {
  return { text, emphasis };
}

// Whether a trend point's best is a rep count rather than pounds (a hold's is seconds either way).
const bodyweightBest = (point) => point.bestHoldSeconds == null && Number(point.weightLb) === 0;

function ordinal(n) {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

// A new best today: the headline's first rule, and the routine's end sheet's record lines (one
// per exercise, by name). The same fold, the same rule.
function newBests(digests, workoutId) {
  return new Set(workoutRecordExerciseIds(digestedWorkouts(digests), workoutId));
}

export function workoutRecords(digests, { workoutId, ready }) {
  if (!ready) return [];
  const bests = newBests(digests, workoutId);
  return workoutExercises(digests, workoutId)
    .filter(({ exerciseId }) => bests.has(exerciseId))
    .map(({ name }) => name);
}

export function workoutHeadline(digests, { workoutId, ready, zone, now, windowStart = null, hiddenSessions = 0 }) {
  if (!ready) return null;
  const exercises = workoutExercises(digests, workoutId);
  // The workout is not in what the device holds (a sync landed between the fold and the tap). Saying
  // nothing is honest; anything else would be measured without it.
  if (exercises.length === 0) return null;

  const workoutCount = digests.reduce((n, digest) => n + digest.workouts.length, 0);
  if (workoutCount === 1 && hiddenSessions === 0) {
    // Not "is in": ending only a routine leaves the workout running (Duet run, Dec 8).
    return line('Your first workout. Everything from here is measured against today.', 'Everything from here');
  }

  const trendOpts = { weeks: ALL_WEEKS, zone, now, windowStart };
  const perExercise = exercises.map(({ exerciseId, name }) => {
    const points = exerciseTrend(digests, exerciseId, trendOpts);
    const index = points.findIndex((p) => p.sessionId === workoutId);
    return { exerciseId, name, points, index, today: points[index] };
  });

  // 1. A new best.
  const bests = newBests(digests, workoutId);
  const records = perExercise.filter((e) => bests.has(e.exerciseId));
  // No "today": the card carries the date.
  if (records.length === 1) return line(`A new best on ${records[0].name}.`, records[0].name);
  if (records.length > 1) return line(`New bests on ${records.length} exercises.`, `${records.length} exercises`);

  // 2. The biggest rise on an earlier workout of the same exercise. est1rmLb is the trend point's
  //    comparable best whatever the exercise's kind (exerciseTrend), so a ratio of two is unitless.
  let best = null;
  for (const e of perExercise) {
    if (e.index <= 0 || digests.some((d) => d.exercises.get(e.exerciseId)?.distanceUnit != null)) continue;
    const first = e.points.find((p) => bodyweightBest(p) === bodyweightBest(e.today));
    if (!(first.est1rmLb > 0) || first.date === e.today.date) continue;
    const gain = (e.today.est1rmLb - first.est1rmLb) / first.est1rmLb;
    if (gain >= MIN_GAIN && (!best || gain > best.gain)) best = { gain, name: e.name, since: first.date };
  }
  if (best) {
    // formatDateLabel says "Yesterday" for yesterday, which is a heading's capital, not a sentence's.
    const since = formatDateLabel(best.since);
    const sinceInSentence = since === 'Yesterday' ? 'yesterday' : since;
    const up = `up ${Math.round(best.gain * 100)}%`;
    return line(`${best.name} is ${up} since ${sinceInSentence}.`, up);
  }

  // 3. The week.
  const overview = trendsOverview(digests, { weeks: ALL_WEEKS, zone, now, hiddenSessions, windowStart });
  const thisWeek = overview.workoutsThisWeek;
  const earlier = overview.weeks.slice(0, -1).map((w) => w.workoutCount);
  if (thisWeek >= 2 && hiddenSessions === 0 && earlier.some((n) => n > 0) && earlier.every((n) => n < thisWeek)) {
    return line(`${thisWeek} workouts this week, your most yet.`, 'your most yet');
  }
  if (overview.currentStreakWeeks >= 2) {
    const inARow = `${overview.currentStreakWeeks} weeks in a row`;
    // On Free the count stops at the History window, so it says no more than it knows.
    return line(overview.streakMayBeLonger ? `At least ${inARow} with a workout.` : `${inARow} with a workout.`, inARow);
  }

  // 4. Plainly, where this one falls. A workout begun before midnight on Sunday is last week's, so
  //    this week may hold none -- and "your 0th workout" is not a sentence.
  if (thisWeek === 0) return null;
  return line(thisWeek === 1 ? 'Your first workout this week.' : `Your ${ordinal(thisWeek)} workout this week.`);
}
