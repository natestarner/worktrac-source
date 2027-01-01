import { formatRestTime } from './datetime';
import { isBodyweightLoad, loadTypeOf } from './exerciseLoad';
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

// "1,818.6": a weight or an estimate in a sentence, with the same commas a whole number has.
const DECIMAL = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export function formatDecimal(n) {
  return DECIMAL.format(Number(n) || 0);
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
//   BW × 5        a weight of 0 is bodyweight, as on a logged set
//   135 lb × 6–8  a range of reps (V221)
//   25 lb × 0:45  a hold's time (`targetSeconds`), which stands where reps would
//   null          no target at all -- render nothing, not an empty row
//
// `tight` writes it as a set's pill does ("187.5lb×10"), for a narrow tile; `unitless` leaves the unit to
// the tile's own label ("187.5×10").
export function formatTarget(target = {}, { tight = false, unitless = false } = {}) {
  const { targetWeight, targetUnit, targetSeconds } = target;
  const space = tight ? '' : ' ';
  const unit = unitless ? '' : `${space}${targetUnit || 'lb'}`;
  const weight = targetWeight == null ? null : Number(targetWeight) === 0 ? 'BW' : `${Number(targetWeight)}${unit}`;
  if (targetSeconds > 0) {
    const time = formatRestTime(targetSeconds);
    return Number(targetWeight) > 0 ? `${weight}${space}×${space}${time}` : time;
  }
  const reps = targetRepsText(target);
  if (weight && reps) return `${weight}${space}×${space}${reps}`;
  if (weight) return weight;
  if (reps) return `${reps} ${reps === '1' ? 'rep' : 'reps'}`;
  return null;
}

// A target's reps as { low, high }: `high` is null for one number. However it was typed, 8 to 6 is 6 to 8, and
// a top with nothing under it is that number.
export function repRange({ targetReps, targetRepsMax } = {}) {
  const [low, high] = [targetReps, targetRepsMax].filter((n) => n > 0).sort((a, b) => a - b);
  return { low: low ?? targetReps ?? null, high: high > low ? high : null };
}

// "8", or "6–8" for a range; null for none.
export function targetRepsText(target) {
  const { low, high } = repRange(target);
  if (low == null) return null;
  return high == null ? String(low) : `${low}–${high}`;
}

const DASH = '–';

// Whether two targets are the same numbers (95 and 95.00 are).
export function sameTarget(a, b) {
  const same = (x, y) => (x == null || y == null ? (x ?? null) === (y ?? null) : Number(x) === Number(y));
  return (
    same(a.targetWeight, b.targetWeight) &&
    same(repRange(a).low, repRange(b).low) &&
    same(repRange(a).high, repRange(b).high) &&
    (a.targetWeight == null || (a.targetUnit ?? 'lb') === (b.targetUnit ?? 'lb'))
  );
}

// Rounds that differ, as { before, parts, after } so a screen can pick one out (the player's list makes
// the round under way bold). The same words as the review's lineText:
//   "95×12, 115×10, 135×8 lb"   the weight changes      "135 lb × 12, 10, 8"   only the reps do
//   "BW×15, BW×12, 5×10 lb"     bodyweight, then added  "15, 12, 10 reps"      no weight at all
// A number nobody planned is "–".
export function targetSetParts(sets, exercise) {
  const bodyweight = isBodyweightLoad(loadTypeOf(exercise));
  const weights = sets.map((s) => (s.targetWeight == null || (bodyweight && Number(s.targetWeight) === 0) ? null : Number(s.targetWeight)));
  const reps = sets.map((s) => targetRepsText(s) ?? DASH);
  const unit = sets.find((s, i) => weights[i] != null)?.targetUnit ?? 'lb';
  if (weights.every((w) => w === weights[0])) {
    return weights[0] == null ? { before: '', parts: reps, after: ' reps' } : { before: `${weights[0]} ${unit} × `, parts: reps, after: '' };
  }
  if (sets.every((s) => s.targetReps == null)) {
    if (!bodyweight && weights.includes(null)) return { before: '', parts: weights.map((w) => (w == null ? DASH : `${w} ${unit}`)), after: '' };
    return { before: '', parts: weights.map((w) => (w == null ? (bodyweight ? 'BW' : DASH) : String(w))), after: ` ${unit}` };
  }
  // A blank among them has no unit, so each weight brings its own: "– lb" read as a mistake (Nate, 2027-01-01).
  if (!bodyweight && weights.includes(null)) {
    const all = weights.map((w, i) => (w != null ? `${w} ${unit}${sets[i].targetReps == null ? '' : `×${reps[i]}`}` : sets[i].targetReps == null ? DASH : `${reps[i]} reps`));
    return { before: '', parts: all, after: '' };
  }
  const parts = weights.map((w, i) => {
    if (w == null && sets[i].targetReps == null) return DASH;
    return `${w == null ? (bodyweight ? 'BW' : DASH) : w}×${reps[i]}`;
  });
  return { before: '', parts, after: ` ${unit}` };
}

// A step's targets as one line of text, or null: every round where they differ, else the one target.
export function targetSetsText(sets, exercise) {
  if (sets.every((s) => sameTarget(s, sets[0]))) return formatTarget(sets[0]);
  const { before, parts, after } = targetSetParts(sets, exercise);
  return `${before}${parts.join(', ')}${after}`;
}
