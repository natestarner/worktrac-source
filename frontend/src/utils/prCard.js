import { canBeRecord, displayWeight, distanceMeasure, epley, fromLb, isAssisted, rankTiebreak, ranksOnValue, ranksOnWeight, speedMeasure, toLb, weightLb } from './formulas';
import { SET_MEASURE_VALUE, beatsPrior } from './prDetection';
import { convertDistance, formatDistance, paceNumber } from './distance';
import { sessionVolume } from './sessionVolume';
import { formatRestTime } from './datetime';
import { formatWhole } from './formatSet';

// What the "New PR!" card says beyond the record itself: how much it beat the last best by, and "Your
// climb", the earlier bests that led to it (Nate chose this card 2026-12-26).
//
// Both are decoration over a record already decided by prDetection.js. Nothing here decides whether a set
// IS a record, and everything here is allowed to answer null: the card then leaves that line or that page
// out rather than guess.

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const PER = { '/mi': 'mile', '/km': 'kilometer', '/500 m': '500 meters' };

// Each kind of number a record can be: how it reads on its own, how a difference reads in a sentence
// ("Beat your best by ..."), and how the same difference reads in a narrow column.
const KINDS = {
  weight: {
    text: (n, unit) => `${n} ${unit}`,
    words: (n, unit) => `${n} ${unit}`,
    short: (n, unit) => `+${n} ${unit}`,
  },
  // Help from an assisted machine: less is better.
  help: {
    text: (n, unit) => `${n} ${unit}`,
    words: (n, unit) => `${n} ${unit} less help`,
    short: (n, unit) => `${n} ${unit} less help`,
    lowerIsBetter: true,
  },
  // A volume: whole numbers, with the thousands separator formatVolume gives it.
  total: {
    text: (n, unit) => `${formatWhole(n)} ${unit}`,
    words: (n, unit) => `${formatWhole(n)} ${unit}`,
    short: (n, unit) => `+${formatWhole(n)} ${unit}`,
  },
  reps: { text: (n) => plural(n, 'rep'), words: (n) => plural(n, 'rep'), short: (n) => `+${plural(n, 'rep')}` },
  seconds: {
    text: (n) => formatRestTime(n),
    words: (n) => (n < 60 ? plural(n, 'second') : formatRestTime(n)),
    short: (n) => `+${formatRestTime(n)}`,
  },
  distance: {
    text: (n, unit) => formatDistance(n, unit),
    words: (n, unit) => formatDistance(n, unit),
    short: (n, unit) => `+${formatDistance(n, unit)}`,
  },
  pace: {
    text: (n, unit) => `${formatRestTime(n)} ${unit}`,
    words: (n, unit) => `${n < 60 ? plural(n, 'second') : formatRestTime(n)} per ${PER[unit] ?? 'mile'}`,
    short: (n) => `${formatRestTime(n)} faster`,
    lowerIsBetter: true,
  },
  speed: {
    text: (n, unit) => `${n.toFixed(1)} ${unit}`,
    words: (n, unit) => `${n} ${unit}`,
    short: (n, unit) => `+${n} ${unit}`,
  },
};

const isHold = (set) => set?.durationSeconds != null;
const isLoaded = (set) => Number(set?.weight) > 0;

// The number a set stands for on one record, as a person reads it: { kind, n, unit }, or null. In the
// household's weight unit and the record set's own distance unit, so two of them can be subtracted.
export function shownMeasure(type, set, { unit, distanceUnit, distanceStyle } = {}) {
  if (!set) return null;
  if (isAssisted(set)) return { kind: 'help', n: displayWeight(weightLb(set), unit), unit, reps: Number(set.reps) };
  if (type === 'heaviest') return isLoaded(set) ? { kind: 'weight', n: displayWeight(weightLb(set), unit), unit } : null;
  if (type === 'longestDistance') {
    if (distanceMeasure(set) == null) return null;
    return { kind: 'distance', n: Number(convertDistance(set.distance, set.distanceUnit, distanceUnit)), unit: distanceUnit };
  }
  if (type === 'bestPace') {
    const pace = speedMeasure(set) == null ? null : paceNumber(set, distanceStyle, distanceUnit);
    return pace && { kind: pace.style === 'speed' ? 'speed' : 'pace', n: pace.n, unit: pace.unit };
  }
  if (isHold(set)) return { kind: 'seconds', n: set.durationSeconds, unit: '' };
  if (!isLoaded(set)) return { kind: 'reps', n: Number(set.reps), unit: '' };
  const est = epley(set.weight, set.reps);
  return { kind: 'weight', n: set.unit === unit ? est : displayWeight(toLb(est, set.unit || 'lb'), unit), unit };
}

export function shownVolume(value, volumeKind, unit) {
  if (value == null) return null;
  if (volumeKind === 'seconds') return { kind: 'seconds', n: Math.round(value), unit: '' };
  if (volumeKind === 'reps') return { kind: 'reps', n: Math.round(value), unit: '' };
  return { kind: 'total', n: Math.round(fromLb(value, unit)), unit };
}

export function measureText(measure) {
  return KINDS[measure.kind].text(measure.n, measure.unit);
}

// The number alone, for a chart whose heading and gain already say the unit.
function bareText(measure) {
  return measureText(measure).split(' ')[0];
}

// How far `next` is past `prior`: { words: "3.7 lb", short: "+3.7 lb" }. Null when the old best isn't
// known, was another kind of number (a first loaded pull-up after a best of 12 reps), or comes out equal
// once rounded, as an equal estimate at a heavier load does.
export function gainOver(next, prior) {
  if (!next || !prior || next.kind !== prior.kind || next.unit !== prior.unit) return null;
  // With the same help, or none, it was the reps that beat it.
  if (next.kind === 'help' && next.n === prior.n) return gainOver({ kind: 'reps', n: next.reps }, { kind: 'reps', n: prior.reps });
  if (!(prior.n > 0)) return null;
  const kind = KINDS[next.kind];
  const gain = Math.round((kind.lowerIsBetter ? prior.n - next.n : next.n - prior.n) * 100) / 100;
  return gain > 0 ? { words: kind.words(gain, next.unit), short: kind.short(gain, next.unit) } : null;
}

// The fewest bests a line can be drawn through: two earlier ones and today's.
const LEAST_POINTS = 3;

const startOf = (session) => Date.parse(session.startedAt);

// "Your climb": the best after each workout that raised it, oldest first, ending with the set (or the
// workout total) just logged. One point per workout, so a first day's warm-up sets don't draw a cliff.
//
//   { points: [{ value, startedAt, label, bare }], gain: { words, short }, prs, past } or null
//
// `prs` counts the records themselves, by the badges' own rule (prDetection.js#beatsPrior), leaving out the
// first set ever, which beat nothing. `value` is the exact number the record ranks on, for drawing.
//
// Read from the History already on this device, so it works with no signal. Free's History is its last 90
// days, which is why the card says "since <date>" and never "all time".
//
// `current` is { sets, startedAt, sessionId, past }: the workout on screen, this set included. Its own copy
// in History is left out, and so is anything after it when it is a past workout.
export function recordClimb(facts) {
  const { points, earlier, prs } = bestsSoFar(facts);
  // Not raised by the workout on screen: this device's History holds a better one the record didn't know
  // of, so there is no climb to today to draw.
  if (points.length === earlier || points.length < LEAST_POINTS) return null;
  const gain = gainOver(points[points.length - 1].measure, points[0].measure);
  if (!gain) return null;
  return {
    prs,
    gain,
    past: !!facts.current.past,
    points: points.map(({ value, startedAt, measure }) => ({
      value,
      startedAt,
      label: measureText(measure),
      bare: bareText(measure),
    })),
  };
}

// Every best up to now, oldest first; `earlier` of them are from before the workout on screen.
function bestsSoFar({ type, set, history, exerciseId, current, volumeKind, shown }) {
  const before = (history || [])
    .filter((s) => s.id == null || s.id !== current.sessionId)
    .filter((s) => !current.startedAt || startOf(s) < Date.parse(current.startedAt))
    .sort((a, b) => startOf(a) - startOf(b));
  const sameKind = (s) => isHold(s) === isHold(set) && (isHold(set) || type !== 'est1rm' || isAssisted(set) || isLoaded(s) === isLoaded(set));

  let best = null;
  let bestTiebreak = null;
  // Only sets of the kind just logged are counted, so there is one best to beat, by whichever name it goes.
  const bests = () => ({ [type]: best, est1rmTiebreak: bestTiebreak, bodyweightReps: best });
  let prs = 0;
  const points = [];
  const add = (sets, startedAt) => {
    let raisedBy = null;
    if (type === 'sessionVolume') {
      const counted = sets.filter(ranksOnWeight);
      const total = counted.length > 0 ? sessionVolume(counted, volumeKind) : 0;
      if (total > 0 && (best == null || total > best)) {
        if (best != null) prs += 1;
        best = total;
        raisedBy = shown.volume(total);
      }
    } else {
      for (const s of sets) {
        const value = ranksOnValue(s) && sameKind(s) ? SET_MEASURE_VALUE[type](s) : null;
        if (value == null || !canBeRecord(value, s) || !beatsPrior(type, value, s, bests())) continue;
        if (best != null) prs += 1;
        best = value;
        if (type === 'est1rm') bestTiebreak = rankTiebreak(s);
        raisedBy = shown.set(s);
      }
    }
    if (raisedBy) points.push({ value: best, startedAt, measure: raisedBy });
  };

  for (const session of before) {
    const entry = (session.entries || []).find((e) => e.exerciseId === exerciseId);
    if (entry) add(entry.sets || [], session.startedAt);
  }
  const earlier = points.length;
  add(current.sets, current.startedAt);
  return { points, earlier, prs };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// How long the best just beaten had stood, in days, as far as this device's History knows; null when it doesn't. One
// from a set earlier in this workout has stood no time at all.
function daysStood({ current, ...facts }) {
  const { points, earlier } = bestsSoFar({ ...facts, current: { ...current, sets: current.sets.slice(0, -1) } });
  if (earlier === 0) return null;
  if (points.length > earlier) return 0;
  const now = current.startedAt ? Date.parse(current.startedAt) : Date.now();
  return (now - Date.parse(points[earlier - 1].startedAt)) / DAY_MS;
}

// What the card's arrival is drawn from (components/shared/prMotions.js): the old best and the new one as numbers of
// one kind, the workout's running total after each set for a volume, and how long the old best stood. `was` is null
// when the two can't be compared.
function arrivalOf({ type, now, prior, current, volumeKind, shown, ...facts }) {
  if (!now) return null;
  const comparable = prior && prior.kind === now.kind && prior.unit === now.unit && prior.n > 0;
  const totals =
    type === 'sessionVolume' && current.sets.map((_, i, all) => shown.volume(sessionVolume(all.slice(0, i + 1), volumeKind)).n);
  return {
    kind: now.kind,
    lowerIsBetter: !!KINDS[now.kind].lowerIsBetter,
    was: comparable ? prior.n : null,
    to: now.n,
    totals: totals || null,
    days: daysStood({ type, current, volumeKind, shown, ...facts }),
  };
}

// The record that gets the large number: the estimate when there is one, since its caption names the whole
// set, else the first in celebration order.
export function leadRecord(prs) {
  return prs.find((pr) => pr.type === 'est1rm') ?? prs[0];
}

// The celebration's rows with what each beat, the lead record's climb, and what its arrival is drawn from:
// { prs, climb, arrival }. A failure in here costs the card a line, a page or its movement, never the card.
export function withGains(rows, { set, unit, distanceStyle, volumeKind, volumeAfter, priors, history, exerciseId, current }) {
  try {
    const ctx = { unit, distanceStyle, distanceUnit: set.distanceUnit };
    const shown = {
      set: (type) => (s) => shownMeasure(type, s, ctx),
      volume: (value) => shownVolume(value, volumeKind, unit),
    };
    const priorMeasure = (type) => {
      if (type === 'sessionVolume') return shown.volume(priors.volume);
      if (type === 'heaviest') {
        return priors.heaviestLb > 0 ? { kind: 'weight', n: displayWeight(priors.heaviestLb, unit), unit } : null;
      }
      return shown.set(type)(type === 'est1rm' ? priors.best : priors[type]);
    };
    const nowMeasure = (type) => (type === 'sessionVolume' ? shown.volume(volumeAfter) : shown.set(type)(set));
    const prs = rows.map((row) => ({ ...row, gain: gainOver(nowMeasure(row.type), priorMeasure(row.type)) }));
    const { type } = leadRecord(rows);
    const facts = { type, set, history, exerciseId, current, volumeKind, shown: { set: shown.set(type), volume: shown.volume } };
    return {
      prs,
      climb: recordClimb(facts),
      arrival: arrivalOf({ ...facts, now: nowMeasure(type), prior: priorMeasure(type) }),
    };
  } catch {
    return { prs: rows, climb: null, arrival: null };
  }
}
