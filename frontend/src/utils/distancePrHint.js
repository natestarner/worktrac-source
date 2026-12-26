import { convertDistance, distanceStep, formatDistance, hasDistance, paceRecordName } from './distance';
import { distanceMeasure, speedMeasure } from './formulas';
import { formatRestTime } from './datetime';

// How close a run has to be before the nudge says how far off it is: within this share of the record
// distance, or of the record pace. The same idea as ExerciseDetail's MAX_HINT_REPS: farther off than
// that, silence is kinder than a number.
const NEAR_DISTANCE = 0.85;
const NEAR_PACE = 1 / 1.12;

// The nudge under the steppers for a set with a distance: { type, arrived, text }, or null for nothing
// worth saying. `bests` is { longestDistance, bestPace } (exerciseSummaryFromHistory.js), and with
// neither there is no record to be near: the first distance is a starting mark.
export function distancePrHint(draft, bests, style) {
  if (!hasDistance(draft) || !(draft.durationSeconds >= 1)) return null;
  const { distanceUnit: unit } = draft;
  const pace = paceRecordName(style);
  const far = distanceMeasure(bests?.longestDistance);
  const fast = speedMeasure(bests?.bestPace);
  const went = distanceMeasure(draft);
  const speed = speedMeasure(draft);

  if (far != null && went > far) return arrived('longestDistance', 'Longest distance');
  if (fast != null && speed != null && speed > fast) return arrived('bestPace', pace);

  if (far != null && went >= far * NEAR_DISTANCE) {
    // In whole taps of +, so the number is one the person can reach.
    const step = distanceStep(unit);
    const perStep = distanceMeasure({ ...draft, distance: step });
    const steps = Math.floor((far - went) / perStep) + 1;
    return { type: 'longestDistance', arrived: false, text: `${formatDistance(steps * step, unit)} farther for a Longest distance PR` };
  }
  if (fast != null && speed != null && speed >= fast * NEAR_PACE) {
    // The longest time that still beats it. The division alone can land a hair past a whole second, which
    // said "0:00 faster" to someone level with their best, so the pace itself has the last word.
    let needed = Math.ceil(went / fast);
    while (needed >= 1 && !(speedMeasure({ ...draft, durationSeconds: needed }) > fast)) needed -= 1;
    const faster = draft.durationSeconds - needed;
    if (needed >= 1) return { type: 'bestPace', arrived: false, text: `${formatRestTime(faster)} faster for a ${pace} PR` };
  }
  return null;
}

function arrived(type, name) {
  return { type, arrived: true, text: `This would be a ${name} PR` };
}

// A record in the unit the person is logging in now, whichever it was set in.
export function bestInUnit(best, unit) {
  if (!best || best.distanceUnit === unit) return best;
  return { ...best, distance: convertDistance(best.distance, best.distanceUnit, unit), distanceUnit: unit };
}
