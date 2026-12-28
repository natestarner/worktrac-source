import { distanceMeasure, setHasNumbers, speedMeasure } from './formulas';
import { effectiveBodyweightReps, effectiveDistanceBests, mergeBestWithLocalSets, mergeHeaviestWithLocalSets } from './exerciseSummaryFromHistory';
import { setPrTypes } from './prDetection';

// The line above Log set while an exercise is in its first workout, where nothing is a PR yet and no card
// shows: whether the numbers on screen are, or would be, today's best. In place of the PR hint, which
// counts down to a record there is none of. `sets` is this workout's, oldest first; `draft` is what Log set
// would save.
//
// Judged by the badges' own rule (setPrTypes), so the line and the row beneath it agree. Top weight alone
// doesn't count: one heavy rep under a better set is not "your best".
export function bestTodayHint(draft, sets) {
  if (!sets?.length) return null;
  if (takesBest(draft, sets)) return { arrived: false, text: 'This would be your best today' };
  const last = sets[sets.length - 1];
  const isNews = sets.length > 1 && takesBest(last, sets.slice(0, -1));
  return isNews && sameNumbers(draft, last) ? { arrived: false, text: 'Best so far today' } : null;
}

function takesBest(set, before) {
  if (!setHasNumbers(set)) return false;
  const distances = effectiveDistanceBests(null, null, before);
  return setPrTypes(set, {
    best: mergeBestWithLocalSets(null, before),
    bodyweightReps: effectiveBodyweightReps(null, null, before),
    heaviestLb: mergeHeaviestWithLocalSets(null, before),
    distance: distanceMeasure(distances?.longestDistance),
    speed: speedMeasure(distances?.bestPace),
  }).some((type) => type !== 'heaviest');
}

const FIELDS = ['weight', 'reps', 'durationSeconds', 'distance'];
const sameNumbers = (a, b) => FIELDS.every((field) => Number(a[field] ?? 0) === Number(b[field] ?? 0));
