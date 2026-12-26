import { formatRestTime } from './datetime';
import { formatDistance, hasDistance } from './distance';

// The single place a logged set becomes text. Every screen that renders a set goes through here --
// the Log tab's rows, History, PRs, the records table, the outbox detail list -- so a new measure
// is added once rather than in each of them.
//
// A set is either weight x reps or added-load x seconds held, decided by its exercise's
// trackingType. The marker is `durationSeconds != null`, NEVER `reps === 0`: 0 reps is also a
// legal strength value (a failed set), and reading it as "this is a hold" would mislabel one.
//
// Times are m:ss via formatRestTime -- the app's one seconds-to-clock formatter, shared with the
// rest timer and the hold timer so a duration never changes shape between where you enter it and
// where you read it back.
//
//   135lb×8      a lift
//   BW×10        a bodyweight set -- a weight of 0 means bodyweight (the handbook says so), and
//                "0lb×10" read as a blank someone forgot to fill in
//   0:45         a bodyweight hold
//   25lb×0:45    a loaded hold
//   4.1mi · 36:30         a run with its distance; "2,000m · 8:04" on a rower
//   20lb · 4.1mi · 36:30  the same in a weight vest. Not "×": three measures side by side aren't a product

// A whole number as text, grouped the reader's way ("1,080" in en-US) -- volumes and other totals.
// Built once: an Intl formatter per call was ~2.2s of History's 7s reload (frontend-core.md).
const WHOLE = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
export function formatWhole(n) {
  return WHOLE.format(Math.round(Number(n) || 0));
}

function isHold(set) {
  return set != null && set.durationSeconds != null;
}

function isBodyweight(set) {
  return Number(set?.weight) === 0;
}

// A timed routine's review (phase 5) can leave either half unrecorded, and a rep step can carry the
// time it took (elapsedSeconds). Only what was RECORDED is shown (Duet loop 5, N1):
//   35lb×12 · 0:40   both halves and the time
//   35lb · 0:40      weight and time; reps not recorded (repsNotRecorded, V148)
//   12 reps · 0:40   reps and time; weight not recorded (weightNotRecorded: the 0 stored is
//                    "unknown", not bodyweight, so it never reads "BW")
//   0:30             only the time
// It used to draw the missing halves as dashes ("—×— in 0:30").
function weightPart(set, spaced) {
  if (set?.weightNotRecorded) return null;
  if (isBodyweight(set)) return 'BW';
  return `${set.weight}${spaced ? ' ' : ''}${set.unit || 'lb'}`;
}

function repsPart(set) {
  return set?.repsNotRecorded ? null : set.reps;
}

function timeTaken(set) {
  return set?.elapsedSeconds != null && !isHold(set) ? formatRestTime(set.elapsedSeconds) : null;
}

function formatLift(set, spaced) {
  const weight = weightPart(set, spaced);
  const reps = repsPart(set);
  const times = spaced ? ' × ' : '×';
  let main = null;
  if (weight != null && reps != null) main = `${weight}${times}${reps}`;
  else if (weight != null) main = weight;
  else if (reps != null) main = `${reps} ${Number(reps) === 1 ? 'rep' : 'reps'}`;
  const time = timeTaken(set);
  if (main && time) return `${main} · ${time}`;
  return main ?? time ?? '—';
}

// A hold's text with its distance, or null for one without.
function formatDistanceSet(set, spaced) {
  if (!hasDistance(set)) return null;
  const load = Number(set.weight) > 0 ? [weightPart(set, spaced)] : [];
  return [...load, formatDistance(set.distance, set.distanceUnit, { tight: !spaced }), formatRestTime(set.durationSeconds)]
    .filter(Boolean)
    .join(' · ');
}

export function formatSet(set) {
  if (isHold(set)) {
    const withDistance = formatDistanceSet(set, false);
    if (withDistance) return withDistance;
    const time = formatRestTime(set.durationSeconds);
    return Number(set.weight) > 0 ? `${set.weight}${set.unit || 'lb'}×${time}` : time;
  }
  return formatLift(set, false);
}

export function formatSetSpaced(set) {
  if (isHold(set)) {
    const withDistance = formatDistanceSet(set, true);
    if (withDistance) return withDistance;
    const time = formatRestTime(set.durationSeconds);
    return Number(set.weight) > 0 ? `${set.weight} ${set.unit || 'lb'} × ${time}` : time;
  }
  return formatLift(set, true);
}

// A trainer's PRESCRIBED target, as text. Lives here rather than beside the Log screen for the
// same reason formatSet does: this is the one place a set becomes words, and a target is a set
// somebody has not done yet.
//
// ⚠️ Unlike a logged set, a target can be PARTIAL. "5 reps at whatever weight you can manage" and
// "135 lb, as many as you get" are both real prescriptions, so each half renders on its own and the
// caller gets null when there is nothing to say. formatSetSpaced cannot be reused directly: it
// assumes both halves are present and would render "undefined lb × 5".
//
//   135 lb × 5    both halves
//   135 lb        a weight, reps left open
//   5 reps        reps, weight left open
//   null          no target at all -- render nothing, not an empty row
//
// `tight` writes it as a set's pill does ("187.5lb×10"), for a narrow tile.
export function formatTarget({ targetWeight, targetReps, targetUnit } = {}, { tight = false } = {}) {
  const space = tight ? '' : ' ';
  const weight = targetWeight == null ? null : `${Number(targetWeight)}${space}${targetUnit || 'lb'}`;
  if (weight && targetReps != null) return `${weight}${space}×${space}${targetReps}`;
  if (weight) return weight;
  if (targetReps != null) return `${targetReps} ${targetReps === 1 ? 'rep' : 'reps'}`;
  return null;
}
