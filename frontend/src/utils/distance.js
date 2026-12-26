import { formatRestTime } from './datetime';

// How far a cardio set went, and the pace worked out from it: the one place the app reads an
// exercise's distanceStyle (V177) and turns a distance into text. The numbers records rank on are
// formulas.js#distanceMeasure and #speedMeasure.
//
// A set keeps the unit it was entered in, as it does for weight. Its limits mirror the backend's
// SetDistance, which drops a distance outside them and keeps the set.

export const MILES = 'mi';
export const KILOMETERS = 'km';
export const METERS = 'm';

const METERS_PER = { [MILES]: 1609.344, [KILOMETERS]: 1000, [METERS]: 1 };
const LONG_NAME = { [MILES]: 'miles', [KILOMETERS]: 'kilometers', [METERS]: 'meters' };

// The most each unit's box holds, and what a tap of + or - moves it by.
export const DISTANCE_MAX = { [MILES]: 999.99, [KILOMETERS]: 999.99, [METERS]: 999999 };
const STEP = { [MILES]: 0.1, [KILOMETERS]: 0.1, [METERS]: 100 };

export const DISTANCE_UNIT_OPTIONS = [
  { label: 'Miles', value: MILES },
  { label: 'Kilometers', value: KILOMETERS },
];

const STYLES = ['pace', 'speed', 'split'];

// 'pace' (time per mile), 'speed' (miles an hour) or 'split' (time per 500 meters), or null for an
// exercise that takes no distance. A catalog cached before the field, and a style this build doesn't
// know, both read as null: a time only, what every timed exercise was (axis D).
export function distanceStyleOf(exercise) {
  return exercise?.trackingType === 'duration' && STYLES.includes(exercise.distanceStyle) ? exercise.distanceStyle : null;
}

// The style to read a set's pace in where the exercise's own isn't at hand: only a rower's or a ski
// machine's distance is in meters.
export function styleForSet(set, style) {
  return style ?? (set?.distanceUnit === METERS ? 'split' : 'pace');
}

export function hasDistance(set) {
  return set?.durationSeconds != null && Number(set.distance) > 0 && METERS_PER[set.distanceUnit] != null;
}

// Before anyone has logged a distance, the unit that goes with the household's weights.
export function defaultDistanceUnit(style, weightUnit) {
  if (style === 'split') return METERS;
  return weightUnit === 'kg' ? KILOMETERS : MILES;
}

const round2 = (n) => Math.round(n * 100) / 100;

export function convertDistance(distance, from, to) {
  if (distance == null || from === to) return distance;
  const converted = (Number(distance) * METERS_PER[from]) / METERS_PER[to];
  return clampDistance(to === METERS ? Math.round(converted) : round2(converted), to);
}

export function clampDistance(distance, unit) {
  return Math.min(DISTANCE_MAX[unit] ?? DISTANCE_MAX[MILES], Math.max(0, distance));
}

// One tap of + or -. Down to nothing is null: an empty box, since a distance is optional.
export function stepDistance(distance, unit, direction) {
  const next = clampDistance(round2((Number(distance) || 0) + direction * (STEP[unit] ?? STEP[MILES])), unit);
  return next > 0 ? next : null;
}

export function distanceStep(unit) {
  return STEP[unit] ?? STEP[MILES];
}

// "Distance (mi)": the box's name for a screen reader, the way "Weight (lb)" is.
export function distanceLabel(unit) {
  return `Distance (${unit})`;
}

export function distanceUnitName(unit) {
  return LONG_NAME[unit] ?? unit;
}

// Built once, like formatSet.js's: an Intl formatter per call is slow over a whole History.
const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function formatDistanceNumber(distance) {
  return NUMBER.format(Number(distance) || 0);
}

// "4.1 mi", or "4.1mi" in a pill, the way a weight is "135 lb" and "135lb".
export function formatDistance(distance, unit, { tight = false } = {}) {
  return `${formatDistanceNumber(distance)}${tight ? '' : ' '}${unit}`;
}

// The pace as numbers: { n, unit, style }, where `n` is whole seconds per `unit` (lower is better) or, for
// a bike, miles or kilometers an hour to one decimal. Null when a half is missing. In `inUnit` when given,
// else the set's own.
export function paceNumber({ distance, distanceUnit, durationSeconds } = {}, style, inUnit = distanceUnit) {
  const seconds = Number(durationSeconds);
  if (!(Number(distance) > 0) || !(seconds > 0) || METERS_PER[distanceUnit] == null) return null;
  const meters = Number(distance) * METERS_PER[distanceUnit];
  const read = styleForSet({ distanceUnit }, style);
  if (read === 'split') return { n: Math.round((seconds * 500) / meters), unit: '/500 m', style: read };
  const per = inUnit === METERS ? MILES : inUnit;
  const count = meters / METERS_PER[per];
  if (read === 'speed') {
    return { n: Number((count / (seconds / 3600)).toFixed(1)), unit: per === KILOMETERS ? 'km/h' : 'mph', style: read };
  }
  return { n: Math.round(seconds / count), unit: `/${per}`, style: read };
}

// The same as text: { value, unit } ("8:54", "/mi").
export function paceParts(set, style, inUnit) {
  const pace = paceNumber(set, style, inUnit);
  return pace && { value: pace.style === 'speed' ? pace.n.toFixed(1) : formatRestTime(pace.n), unit: pace.unit };
}

export function formatPace(set, style, inUnit) {
  const parts = paceParts(set, style, inUnit);
  return parts && `${parts.value} ${parts.unit}`;
}

// Faster than anyone goes, so a slip in the distance or the time: 3.1 miles in 1:00 took the pace record
// at 0:19 /mi (Claude's regression, 2026-12-26). In meters a second, each a little past the fastest there
// is: the 100 m sprint is about 10.4, a 500 m row a little under 7.5, and a road bike's sprint about 21.
const TOP_SPEED = { pace: 10.8, split: 8.4, speed: 27 };

// Whether to ask before saving it. It only ever asks: a number the app doubts is still theirs to keep.
export function isImplausiblePace(set, style) {
  if (!hasDistance(set) || !(Number(set.durationSeconds) > 0)) return false;
  const speed = (Number(set.distance) * METERS_PER[set.distanceUnit]) / Number(set.durationSeconds);
  return speed > TOP_SPEED[styleForSet(set, style)];
}

// What its pace record is called: a bike's own display says speed.
export function paceRecordName(style) {
  return style === 'speed' ? 'Best speed' : 'Best pace';
}

export function paceWord(style) {
  return style === 'speed' ? 'speed' : 'pace';
}
