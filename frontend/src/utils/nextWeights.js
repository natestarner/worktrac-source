import { isAssistedLoad } from './exerciseLoad';
import { isFromTimedRoutine } from './exerciseSummaryFromHistory';
import { FIELD_LIMITS } from './fieldLimits';
import { formatSetSpaced, sameTarget } from './formatSet';
import { formatDateLabel, toLocalDateStr } from './datetime';
import { isWorkingSet, lbE7 } from './formulas';
import { withPlan } from './planTargets';
import { count } from './programWords';
import { carriedTarget, writtenStep } from './stepAlternatives';
import { DAY_MS, LONG_BREAK_DAYS, suggestTarget } from './suggestedTarget';
import { editLine, shownReps, shownWeight } from './timedReview';
import { targetsFor } from './timedSteps';

// What a timed routine's review does for NEXT time: keeps the weights used, and offers a little more where it
// was easy. Both are the person's own targets at the routine's steps (lib/raiseTarget.js), so the player, the
// review and the Watch open at them with nothing new to read. Pure.
//
// WEIGHTS ONLY. The weight is what somebody picks up before a step; the reps are what they then manage, so they
// are asked each time. Filling the review in from the last set did more harm than good (Nate, Dec 11), and a
// target of reps would do the same: planned reps already there stay as they are, and none are made up.

// A step with no reps planned plays to a clock, and only the reps done can say a weight was light. The usual range
// for building strength and muscle ends at 12. A step up of more than a tenth is a big one on a light dumbbell, so
// it takes a few more.
const EASY_REPS = 12;
const EASY_REPS_FOR_A_BIG_STEP = 15;
const BIG_STEP = 0.1;
// Fewer than this in a round and the weight is heavy enough already, whatever they lift on their own.
const HOLDING_UP_REPS = 8;

const NONE = { weight: null, reps: null, unit: null };
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const isOn = (row) => row.ticked || row.saved;
const asField = ({ weight, reps, repsMax, unit }) => ({
  targetWeight: weight,
  targetReps: reps,
  ...(repsMax > 0 ? { targetRepsMax: repsMax } : {}),
  targetUnit: weight == null ? null : unit,
});
const asValue = ({ targetWeight, targetReps, targetRepsMax, targetUnit }) => ({
  weight: targetWeight ?? null,
  reps: targetReps ?? null,
  ...(targetRepsMax > 0 ? { repsMax: targetRepsMax } : {}),
  unit: targetWeight == null ? null : (targetUnit ?? 'lb'),
});

// The person's target at a line's step for the exercise they did, as the server has it: { weight, reps, repsMax?, unit, sets? }.
// Null where there is nowhere to keep one: a step that has gone, an exercise done only today, or a week of a program
// with its own targets (utils/programNumbers.js), whose lighter weights must not become the routine's.
export function targetAtLine(routine, line, keeps = null) {
  const step = writtenStep(routine?.exercises?.find((s) => s.id != null && sameId(s.id, line.stepId)));
  if (!step || step.weekTarget) return null;
  if (sameId(step.exerciseId, line.exerciseId)) return { ...(step.ownTarget === false ? NONE : fieldsOf(step)), ...(withPlan(step).planTarget ? { plan: true } : {}) };
  const theirs = step.alternativeTargets?.find((t) => sameId(t.exerciseId, line.exerciseId));
  if (theirs) return fieldsOf(theirs);
  const again = [...(step.alternatives ?? []), step.chosen, keeps?.[line.stepId]].some((e) => sameId(e?.exerciseId, line.exerciseId));
  return again ? { ...NONE, carried: carriedTarget(step, step.trackingType !== 'duration' && !line.timed) } : null;
}

function fieldsOf(t) {
  const value = asValue(t);
  return t.targetSets?.length > 0 ? { ...value, sets: t.targetSets } : value;
}

const withoutCarried = ({ carried: _carried, plan: _plan, ...target }) => target;

// The same target with the weights used in it, or null when that changes nothing. A round with no weight of its own
// (skipped, or left blank) is planned as it was where each round has a weight planned (2.7's end user test, TMR-F1: one
// round done of 20, 25 and 30 lb made them all 20), or else like the others where they all agree.
function withWeights(target, line, weightAt) {
  const count = line.rounds.length;
  const from = target.carried ?? {};
  const planned = targetsFor({ targetSets: target.sets ?? from.targetSets }, count);
  const before = line.rounds.map((_, i) => planned?.[i] ?? asField({ ...target, reps: target.reps ?? from.targetReps ?? null, repsMax: target.repsMax ?? from.targetRepsMax }));
  const used = line.rounds.map((row, i) => (isOn(row) && Number(weightAt(row, i)) > 0 ? Number(weightAt(row, i)) : null));
  const known = [...new Set(used.filter((w) => w != null))];
  if (known.length === 0) return null;
  const after = before.map((t, i) => {
    const weight = used[i] ?? (known.length === 1 && planned?.[i]?.targetWeight == null ? known[0] : null);
    return weight == null ? t : { ...t, targetWeight: weight, targetUnit: line.rounds[i].unit ?? 'lb' };
  });
  if (target.carried == null && after.every((t, i) => sameTarget(t, before[i]))) return null;
  const to = asValue(after[0]);
  return after.every((t) => sameTarget(t, after[0])) ? to : { ...to, sets: after };
}

// The weights kept for next time, as { from, to }, or null when they are what is planned already. `keepPlanned`: a
// weight somebody planned stands, and only a missing one is filled in (a trainer's targets are the trainer's).
export function rememberedWeights(target, line, { keepPlanned = false } = {}) {
  if (!target) return null;
  const planned = target.weight != null || target.sets?.some((t) => t.targetWeight != null);
  if (keepPlanned && planned) return null;
  const to = withWeights(target, line, shownWeight);
  return to && { from: withoutCarried(target), to };
}

// A little more next time, or null: every round done, at one weight, for the planned reps (the rule Log has,
// suggestedTarget.js) or, with none planned, for EASY_REPS. { weight, reps?, unit }: `reps` only where they go up
// in its place.
export function easyEnough(target, line, { weightStep, loadType }) {
  const did = atOneWeight(target, line, { weightStep, loadType });
  if (!did) return null;
  const { weight, unit, reps, heavier } = did;
  const planned = plannedReps(target);

  if (planned != null) {
    const aim = asField({ weight, reps: planned, repsMax: target.repsMax ?? target.carried?.targetRepsMax, unit });
    const offer = suggestTarget({
      target: { count: reps.length, sets: [aim], differ: false },
      lastSession: { startedAt: new Date().toISOString(), sets: reps.map((n) => ({ weight, reps: n, unit })) },
      weightStep,
      unit,
      loadType,
    });
    if (!offer) return null;
    return offer.to.weight > weight ? { weight: offer.to.weight, unit } : { weight, reps: offer.to.reps, unit };
  }
  const enough = weightStep / weight > BIG_STEP ? EASY_REPS_FOR_A_BIG_STEP : EASY_REPS;
  return reps.every((n) => n >= enough) && heavier <= FIELD_LIMITS.maxWeight ? { weight: heavier, unit } : null;
}

const plannedReps = (target) => target.reps ?? target.carried?.targetReps ?? null;

// Every round done, at one weight, with its reps in: what either offer goes by. `heavier` is one step up. Null where
// the reps are the plan's (planTargets.js): the plan says what comes next.
function atOneWeight(target, { rounds, timed }, { weightStep, loadType }) {
  if (!target || target.sets || target.plan || timed || isAssistedLoad(loadType) || !(weightStep > 0) || !rounds.every(isOn)) return null;
  const weights = new Set(rounds.map((row) => Number(shownWeight(row))));
  const [weight] = weights;
  const reps = rounds.map(shownReps);
  if (weights.size > 1 || !(weight > 0) || reps.some((n) => !(n > 0))) return null;
  return { weight, unit: rounds[0].unit ?? 'lb', reps, heavier: Math.round((weight + weightStep) * 100) / 100 };
}

// The same step up for somebody who has lately done EASY_REPS at that weight or more OUTSIDE a timed routine
// (Nate, 2026-12-27: one history, each routine keeps its own weight, and lifting elsewhere can only prompt an offer).
// Never the weight they lifted there: a circuit's rests are short, so theirs is lighter for a reason. `saw` is the
// set it goes by, to say why. Only where no reps are planned, since planned ones say by themselves whether it was
// easy. Made once for a weight on a device (lib/outsideOffers.js). `sessions` is History, newest first.
export function liftedElsewhere(target, line, { sessions, weightStep, loadType, keepPlanned = false, now = Date.now() }) {
  const did = atOneWeight(target, line, { weightStep, loadType });
  if (!did || plannedReps(target) != null || (keepPlanned && target.weight != null)) return null;
  const { heavier: weight, unit, reps } = did;
  if (reps.some((n) => n < HOLDING_UP_REPS) || weight > FIELD_LIMITS.maxWeight) return null;
  const load = (set) => lbE7(set.weight, set.unit || 'lb');
  const shows = (set) =>
    isWorkingSet(set) && !isFromTimedRoutine(set) && !set.weightNotRecorded && !set.repsNotRecorded && set.reps >= EASY_REPS && load(set) >= lbE7(weight, unit);
  for (const { startedAt, entries } of sessions ?? []) {
    if (now - Date.parse(startedAt) >= LONG_BREAK_DAYS * DAY_MS) return null;
    const sets = (entries.find((e) => sameId(e.exerciseId, line.exerciseId))?.sets ?? []).filter(shows);
    if (sets.length > 0) return { weight, unit, saw: { ...sets.reduce((a, b) => (load(b) > load(a) ? b : a)), startedAt } };
  }
  return null;
}

// The target once an offer is taken, as { from, to }.
export function takenOffer(target, line, offer) {
  const to = withWeights(target, line, () => offer.weight) ?? withoutCarried(target);
  return { from: withoutCarried(target), to: offer.reps == null ? to : { ...to, reps: offer.reps } };
}

// What a line leaves for next time, as { from, to } for lib/raiseTarget.js, or null: the offer taken on it, else its
// weights unless the switch is off. Both are on the run with the review's other edits.
export function nextTarget(run, personId, line, routine, { keepPlanned = false } = {}) {
  const target = targetAtLine(routine, line, run.keep?.[personId]);
  if (!target) return null;
  const offer = offerTaken(run, personId, line);
  if (offer) return takenOffer(target, line, offer);
  return remembers(run, personId) ? rememberedWeights(target, line, { keepPlanned }) : null;
}

export const remembers = (run, personId) => run.review?.[personId]?.remember !== false;

export function setRemembers(run, personId, remember) {
  return { ...run, review: { ...(run.review ?? {}), [personId]: { ...(run.review?.[personId] ?? {}), remember } } };
}

// Null once the numbers it came from have changed.
export function offerTaken(run, personId, line) {
  const next = run.review?.[personId]?.[`line-${line.key}`]?.next;
  return next?.did === lineNumbers(line) ? next.offer : null;
}

export function takeOffer(run, personId, line, offer) {
  return editLine(run, personId, line.key, { next: offer && { offer, did: lineNumbers(line) } });
}

// "Try 32.5 lb next time" and, taken, "32.5 lb next time".
export function offerText({ weight, reps, unit }) {
  return `${reps == null ? `${weight} ${unit}` : count(reps, 'rep')} next time`;
}

// "You did 45 lb × 12 yesterday", or null for an offer that needs no reason: it goes by the sets above it.
export function offerReason({ saw }) {
  if (!saw) return null;
  const day = formatDateLabel(toLocalDateStr(saw.startedAt));
  return `You did ${formatSetSpaced(saw)} ${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : `on ${day}`}`;
}

function lineNumbers(line) {
  return line.rounds.map((row) => `${isOn(row)}:${shownWeight(row)}${row.unit}x${shownReps(row)}`).join(',');
}
