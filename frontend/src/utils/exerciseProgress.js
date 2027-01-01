import { combineExercise, exerciseTrend, isoDay, localDay, prBoard, trendStart } from './statsFromHistory';
import { convertDistance, hasDistance, paceNumber } from './distance';
import { comparableLb, distanceMeasure, ranksOnValue, speedMeasure } from './formulas';

// One exercise over the period picked, as Trends draws it: its line on its own page, and its row in the list.
// Read off the History digests (statsFromHistory.js), so it works with no signal by the same code.

// What the exercise is measured in here: 'distance', 'time', 'assisted' (help, less is better), 'reps' or 'weight'. Judged on the workouts in view,
// not on its whole history, because one weighted pull-up last year must not leave three months of bodyweight
// ones with no line. With none in view, the whole history decides.
function kindOf(exercise, points) {
  // One whose sets used to be timed and are now counted in reps reads as what these workouts were.
  if (exercise.durationTracked && (!points.length || points.some((p) => p.bestHoldSeconds != null))) {
    const far = points.length ? points.some((p) => p.distance != null) : exercise.longestDistance != null;
    return far ? 'distance' : 'time';
  }
  if (exercise.assisted) return 'assisted';
  const bodyweight = points.length ? points.every((p) => p.weightLb === 0) : exercise.bodyweightOnly;
  return bodyweight ? 'reps' : 'weight';
}

// `style` is how the exercise says its pace (distance.js#distanceStyleOf). Null for an exercise with no sets here.
// Each point is exerciseTrend's, plus the sets, the note left on that exercise that day, the best estimate among the
// sets with weight on (est1rmLb is a rep count when a bodyweight set was the best one), and how far and how fast, in
// the unit of the latest set with a distance.
//
// `done` is every workout of it in the period, oldest first, with every set as it was logged. It can hold more than
// `points`: a workout whose sets have nothing that ranks was still done, and has no place on the line.
export function exerciseProgress(digests, exerciseId, { weeks, zone, now, windowStart = null, style = null }) {
  const exercise = combineExercise(digests, exerciseId);
  if (!exercise) return null;
  const workouts = new Map(exercise.sessionLists.flat().map((point) => [point.session.id, point]));
  const unit = exercise.distanceUnit;
  let firstEver = null;
  for (const { session, best } of workouts.values()) {
    if (best && (!firstEver || session.startedAt < firstEver.startedAt)) firstEver = session;
  }

  const entryIn = (session) => session.entries?.find((e) => e.exerciseId === exerciseId);
  const points = exerciseTrend(digests, exerciseId, { weeks, zone, now, windowStart }).map((trend) => {
    const { session, items } = workouts.get(trend.sessionId);
    const sets = items.map((i) => i.set);
    const loaded = items
      .filter((i) => i.loaded && i.set.durationSeconds == null && ranksOnValue(i.set))
      .map(({ set }) => comparableLb(set.weight, set.reps, set.unit));
    let distance = null;
    let pace = null;
    let sprint = null;
    for (const set of sets) {
      if (!hasDistance(set) || !ranksOnValue(set)) continue;
      distance = Math.max(distance ?? 0, convertDistance(set.distance, set.distanceUnit, unit));
      const speed = paceNumber(set, style, unit);
      if (!speed) continue;
      const faster = (than) => than == null || (speed.style === 'speed' ? speed.n > than : speed.n < than);
      if (speedMeasure(set) == null) sprint = faster(sprint) ? speed.n : sprint;
      else pace = faster(pace) ? speed.n : pace;
    }
    return {
      ...trend,
      // A first workout beat nothing, so its dot is not marked.
      isPr: trend.isPr && session !== firstEver,
      sets,
      note: entryIn(session)?.note || null,
      loadedEst1rmLb: loaded.length ? Math.round(Math.max(...loaded) * 10) / 10 : null,
      distance,
      pace,
      sprint,
    };
  });

  // A set too short for Best pace is not on the line either, or a sprint would sit above the record beside it. Where
  // every one in view is that short, they are what there is to draw.
  const onlySprints = points.every((p) => p.pace == null);
  for (const point of points) {
    if (onlySprints) point.pace = point.sprint;
    delete point.sprint;
  }

  const kind = kindOf(exercise, points);
  if (kind === 'distance') markDistanceRecords(points, [...workouts.values()]);
  const start = trendStart({ weeks, zone, now, windowStart });
  const records = new Set(points.filter((p) => p.isPr).map((p) => p.sessionId));
  const done = [...workouts.values()]
    .map(({ session }) => ({ session, day: localDay(session.startedAt, zone) }))
    .filter(({ day }) => day >= start)
    .map(({ session, day }) => {
      const { sets = [], note = null } = entryIn(session) ?? {};
      return { sessionId: session.id, date: isoDay(day), isPr: records.has(session.id), note: note || null, sets };
    });
  const lastDay = Math.max(...[...workouts.values()].map(({ session }) => localDay(session.startedAt, zone)));
  return {
    exerciseId,
    name: exercise.name,
    kind,
    distanceUnit: unit,
    points,
    done,
    // Over everything held here, whatever the period, as its records are.
    // A day with only a warm-up is no workout of it in any other total, so not here either.
    workoutCount: [...workouts.values()].filter((point) => point.allSets > 0).length,
    // Every day it is in History, those included.
    daysDone: workouts.size,
    setCount: exercise.workingSets,
    longestDistance: exercise.longestDistance,
    bestPace: exercise.bestPace,
    totalDistance: [...workouts.values()]
      .flatMap(({ items }) => items)
      .reduce((sum, { set }) => sum + (hasDistance(set) ? convertDistance(set.distance, set.distanceUnit, unit) : 0), 0),
    lastWorkout: isoDay(lastDay),
  };
}

// On a run the record a dot marks is the distance, where exerciseTrend's is the time. Measured as the record is:
// read in one unit, 5 and 5.01 km are the same 3.11 miles.
function markDistanceRecords(points, workouts) {
  const byId = new Map(points.map((p) => [p.sessionId, p]));
  let best = null;
  for (const { session, items } of [...workouts].sort((a, b) => (a.session.startedAt < b.session.startedAt ? -1 : 1))) {
    const far = items
      .filter(({ set }) => hasDistance(set) && ranksOnValue(set))
      .reduce((most, { set }) => Math.max(most, distanceMeasure(set)), 0);
    const point = byId.get(session.id);
    if (point) point.isPr = best != null && far > best;
    if (far > 0) best = Math.max(best ?? 0, far);
  }
}

// Every exercise with a workout in the period, the most trained first.
export function exercisesInPeriod(digests, { styles, ...period }) {
  return prBoard(digests)
    .map((row) => exerciseProgress(digests, row.exerciseId, { ...period, style: styles?.get(row.exerciseId) ?? null }))
    .filter((exercise) => exercise.points.length > 0)
    .sort((a, b) => b.points.length - a.points.length);
}

// The heaviest set done for each number of reps, or more: [{ weightLb, reps, date }], fewest reps first. A set beaten
// by one at least as heavy for more reps is left out. At most five, evenly spread, both ends kept.
//
// Null under three: the ends are always "Heaviest weight" and "Most reps in a set", which the records above it
// already say.
export const MIN_REP_BESTS = 3;
const MAX_REP_BESTS = 5;
export function bestAtEachRepCount(digests, exerciseId) {
  const items = (combineExercise(digests, exerciseId)?.sessionLists ?? [])
    .flat()
    .flatMap((point) => point.items)
    .filter((item) => item.loaded && item.set.reps > 0 && ranksOnValue(item.set))
    // Heaviest first; then more reps; then the earlier workout, as every record's tie goes.
    .sort((a, b) => b.lb - a.lb || b.set.reps - a.set.reps || (a.session.startedAt < b.session.startedAt ? -1 : 1));
  const best = [];
  for (const item of items) {
    if (best.length === 0 || item.set.reps > best[best.length - 1].reps) {
      best.push({ reps: item.set.reps, weightLb: item.lb / 1e7, startedAt: item.session.startedAt });
    }
  }
  if (best.length < MIN_REP_BESTS) return null;
  if (best.length <= MAX_REP_BESTS) return best;
  return Array.from({ length: MAX_REP_BESTS }, (_, i) => best[Math.round((i * (best.length - 1)) / (MAX_REP_BESTS - 1))]);
}
