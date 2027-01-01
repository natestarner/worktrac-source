// THE set-level record measures on the client: epley (est. 1RM), comparableValue (the number a set
// is ranked by) and weightLb (top weight), plus the pound conversion under them. The celebration,
// History's and the Log screen's badges, the offline summary and the PRs board all read these.
// Their server twins are EpleyCalculator.java, SetMeasures.java and UnitConverter.java, and the two
// sides are pinned by shared/record-rules/set-measures-cases.json, which BOTH test suites run
// (formulas.test.js, SetMeasuresTest.java). Change a rule on one side only and a build fails.

import { convertDistance, defaultDistanceUnit, hasDistance } from './distance';

const LB_PER_KG = 2.20462;
// The same factor as an integer (x 1e5), so toLb can convert without floating-point error. Must
// equal LB_PER_KG -- and UnitConverter.java's -- which the shared set-measure cases check.
const LB_PER_KG_E5 = 220462;

// The highest rep count that still contributes to an estimated 1RM. Mirrors
// backend/.../stats/EpleyCalculator.java#EST_1RM_REP_CAP -- keep the two in step.
export const EST_1RM_REP_CAP = 12;

// Epley, with reps clamped at EST_1RM_REP_CAP. The clamp is what stops the measure being gamed:
// Epley is only validated to roughly 10-12 reps and climbs without bound past that, so an uncapped
// 135x30 estimates to 270 lb and takes the record off a genuine 225x3.
//
// Clamping rather than excluding a high-rep set keeps the measure MONOTONIC -- more reps never
// lowers your score, it only stops raising it. Excluding them would create a cliff where 12 reps
// counts and 13 vanishes, leaving someone's hardest set off the board entirely.
//
// This is deliberately NOT applied to comparableLb's weight-0 branch below, where a bodyweight set
// ranks on its raw rep count -- a cap there would tie every pull-up set above 12 forever.
//
// ⚠️ EXACT, IN INTEGERS, and it has to be. weight x (30 + reps) / 30, rounded half-up to 0.1, with
// the weight taken in hundredths -- the database's own precision (DECIMAL(6,2)). This used to be
// floating point, and the server's version rounded reps/30 to ten decimals first; at every
// estimate ending exactly in x.x5 the two rounded opposite ways (187.5 x 7 = 231.25 was 231.3 here
// and 231.2 on the PRs board). shared/record-rules/set-measures-cases.json pins this to
// EpleyCalculator.java, ties included.
export function epley(weight, reps) {
  const hundredths = Math.round(Number(weight) * 100);
  const effectiveReps = reps <= 1 ? 0 : Math.min(reps, EST_1RM_REP_CAP);
  // tenths = hundredths * (30 + r) / 300, rounded half up -- floor((2n + d) / 2d) on integers.
  const numerator = hundredths * (30 + effectiveReps);
  return Math.floor((2 * numerator + 300) / 600) / 10;
}

// Pounds, as the nearest double to the EXACT decimal the server computes with BigDecimal. The
// conversion is done on integers (hundredths of the entered weight x 2.20462 x 1e5), divided once:
// plain `weight * 2.20462` lands a hair above the exact value for some weights (32.52 kg), and
// since the server sends its thresholds exact, re-logging your own best would then "beat" it.
// Inputs are weights or est.-1RM values, both of which have at most two decimals.
export function toLb(weight, unit) {
  return lbE7(weight, unit) / 1e7;
}

// Pounds x 1e7 as an EXACT integer. Anything that sums pounds (sessionVolume.js) adds these and
// divides once, so a total is the same exact decimal the server's BigDecimal sum is -- adding
// already-rounded doubles would drift from it by an ulp and let a repeat of a record "beat" it.
export function lbE7(weight, unit) {
  const hundredths = Math.round(Number(weight) * 100);
  return unit === 'kg' ? hundredths * LB_PER_KG_E5 : hundredths * 100000;
}

// An assisted machine's number is HELP: the counterweight lifts that much of the person (`assisted` on the set,
// from its exercise's load type). So less of it is the better set, however many reps the easier one had, then
// more reps at the same help, and a set with no help is the best of them. Nothing says how strong that makes
// anyone (it needs their body weight), so there is no estimate and no top weight, and help is in no volume
// (sessionVolume.js). Mirrors SetMeasures.java, pinned by the shared cases.
export const isAssisted = (set) => set?.assisted === true;

// THE top-weight measure: the load on the bar in pounds, so kg and lb sets rank together. Weight 0
// (bodyweight) is 0, which is why top weight never fires for one. Also the load half of every
// weight x reps figure (sessionVolume.js). Mirrors SetMeasures.java#weightLb, pinned by the shared
// cases -- read it through here, never as an inline toLb(set.weight).
export function weightLb(set) {
  return toLb(Number(set?.weight) || 0, set?.unit || 'lb');
}

export function convertWeight(weight, fromUnit, toUnit) {
  if (fromUnit === toUnit) return weight;
  if (fromUnit === 'kg' && toUnit === 'lb') return Math.round(weight * LB_PER_KG * 2) / 2;
  if (fromUnit === 'lb' && toUnit === 'kg') return Math.round((weight / LB_PER_KG) * 2) / 2;
  return weight;
}

// A pound figure in the household's unit, not rounded: what a total or a chart reads.
export function fromLb(lb, unit) {
  return unit === 'kg' ? Number(lb) / LB_PER_KG : Number(lb);
}

// A pound figure as TEXT, in the household's unit, to one decimal. The measures above are exact on
// purpose (ranking compares them with no tolerance), so a kg set read in pounds is 50.5 kg =
// 111.33331 lb, and convertWeight leaves a same-unit value alone. Printing that raw put
// "137.347826 lb" on the PRs board (1.5 test pass, 2026-11-28). Display only -- never rank,
// compare or store what this returns.
//
// ⚠️ Not through convertWeight, whose half kilo is for a box someone is about to lift from: it showed
// 41.25 kg as 41.5, and an estimate of 116.7 as 116.5 beside Log's 116.7. Records arrive as pounds to
// one decimal, so a kilo figure comes back up to 0.023 off, near enough to know a quarter kilo (the
// smallest plates) from the tenths either side of it.
const LOST_IN_POUNDS = 0.024;

export function displayWeight(lb, unit) {
  const value = fromLb(lb, unit);
  const quarter = Math.round(value * 4) / 4;
  if (unit === 'kg' && Math.abs(value - quarter) < LOST_IN_POUNDS) return quarter;
  return Math.round(value * 10) / 10;
}

// How far a set went, in whole hundred-thousandths of a meter, or null without a distance: what Longest
// distance ranks on. Every distance is stored in hundredths of its unit, and this measure holds each of
// those exactly, so miles and kilometers compare with no rounding and the server gets the same number.
// Mirrors SetMeasures#distance.
const DISTANCE_PER_HUNDREDTH = { mi: 1609344, km: 1000000, m: 1000 };

export function distanceMeasure(set) {
  const per = DISTANCE_PER_HUNDREDTH[set?.distanceUnit];
  if (!per || set.durationSeconds == null || !(Number(set.distance) > 0)) return null;
  return Math.round(Number(set.distance) * 100) * per;
}

// What Best pace (Best speed on a bike) ranks on: distance over time, higher is better. Null for a set
// too short to count, under 1 mile, 1 kilometer or 500 meters by the unit it was entered in, so a sprint
// can't hold the record over every run. Mirrors SetMeasures#speed.
const LEAST_FOR_PACE = { mi: 160934400, km: 100000000, m: 50000000 };

export function speedMeasure(set) {
  const measured = distanceMeasure(set);
  if (measured == null || !(set.durationSeconds >= 1) || measured < LEAST_FOR_PACE[set.distanceUnit]) return null;
  return measured / set.durationSeconds;
}

// Prefill weight/reps, in this order of preference:
//
// 1. The same set-index in the most recent prior session -- e.g. if you're about to log your
//    2nd set today, this picks the 2nd set from last session (not just the last set overall),
//    clamping to the last available set if today's session has already gone further than last
//    time did. Converted to today's default unit if the prior set was recorded in another.
// 2. The last set already logged TODAY for this exercise. Only reachable on an exercise with
//    no prior session at all, and it is what stops a brand-new exercise re-seeding to the
//    empty default before every single set of its first-ever workout.
// 3. Nothing to go on: `weight: null`, meaning "no history yet".
//
// `null` is a display state, not a validation gate -- ExerciseDetail renders it as an em dash
// and logs it as 0. That deliberately makes a first-ever bodyweight exercise (pull-up, plank)
// correct with no interaction: 0 already means "bodyweight" everywhere downstream
// (comparableLb, prSort.isBodyweight, the backend's bodyweightOnly). The previous 45 lb default
// was wrong for those, wrong for dumbbells and machines, and only right for a barbell.
//
// `todaysSets` must be the MERGED set list (ExerciseDetail's displaySets), never the raw
// sessionSets query -- see the call site.
// The same walk resolves the second measure too: `reps` for a lift, `durationSeconds` for a hold.
// Both are always returned so ExerciseDetail can read whichever its exercise uses without the
// prefill needing to know the exercise's type.
//
// A timed routine can save a set whose weight or reps nobody knew (weightNotRecorded /
// repsNotRecorded). Its stored 0 is "unknown", so it is never offered as a number: Log set opened
// ready to save "BW × 0" (Duet, 2026-12-25). Each number is looked up on its own: the set the order
// above picks, then the nearest set of that workout that has it, then today's latest, then
// `earlier` (exerciseSummaryFromHistory.js#lastKnownNumbers: the last ones recorded in any workout).
//
// `distanceStyle` is a cardio exercise's (V177, utils/distance.js). Its distance comes from the picked
// set alone, never from an older one: a run logged without a distance opens without one again. The unit
// is the one this exercise was last logged in, today's sets first, which is how "Distance in" in
// Customize is remembered with nothing stored for it.
//
// Warm-ups are passed over on both sides: the set after two of them is the first one that counts, so it
// opens at last time's first.
export function computePrefillDraft(lastSession, todaysSets, defaultUnit, earlier = null, distanceStyle = null) {
  const todays = (todaysSets || []).filter(isWorkingSet);
  const last = (lastSession?.sets ?? []).filter(isWorkingSet);
  const idx = last.length > 0 ? Math.min(todays.length, last.length - 1) : -1;
  const fromLast = [...last.slice(0, idx + 1).reverse(), ...last.slice(idx + 1)];
  const latestToday = [...todays].reverse();
  // Cardio with a distance, once today has gone past last time's sets: today's latest, not last time's
  // last one. A second run is a run like the one just finished; its old time and distance were a
  // different run's. A lift keeps the clamp above, where the last set's weight is the plan.
  const pastLastTime = distanceStyle != null && todays.length >= last.length;
  const candidates = pastLastTime ? [...latestToday, ...fromLast] : [...fromLast, ...latestToday];
  const picked = candidates[0];
  const weighed = candidates.find((s) => !s.weightNotRecorded) ?? earlier?.weighed;
  const counted = candidates.find((s) => !s.repsNotRecorded) ?? earlier?.counted;
  // A hold with no added load on record is an ordinary bodyweight hold, so it still opens at 0.
  const noWeight = picked?.durationSeconds != null ? 0 : null;
  return {
    weight: weighed ? convertWeight(weighed.weight, weighed.unit || 'lb', defaultUnit) : noWeight,
    reps: counted ? counted.reps : 8,
    // Cardio with a distance has no time to suggest before it has been logged; a hold keeps its 0:30.
    durationSeconds: picked?.durationSeconds ?? (distanceStyle ? null : 30),
    ...(distanceStyle ? prefillDistance(picked, [...todays].reverse().concat([...last].reverse()), distanceStyle, defaultUnit) : {}),
  };
}

function prefillDistance(picked, latestFirst, style, weightUnit) {
  const unit = latestFirst.find(hasDistance)?.distanceUnit ?? defaultDistanceUnit(style, weightUnit);
  return {
    distance: hasDistance(picked) ? convertDistance(Number(picked.distance), picked.distanceUnit, unit) : null,
    distanceUnit: unit,
  };
}

// The same, for a set with a target (Nate, 2026-12-25: "if a set has a target, default to using that no
// matter what. If it doesn't, use what they did last time like it does today"). `usual` is what
// computePrefillDraft says, or null while the screen doesn't know last time yet; `target` is this set's
// (timedSteps.js#targetForNextSet), or null. Each half on its own: a target of reps alone still takes its
// weight from last time, and a half nobody knows stays blank.
export function prefillWithTarget(usual, target, defaultUnit) {
  if (!target) return usual;
  const { weight = null, reps = null, durationSeconds = null } = usual ?? {};
  return {
    ...usual, // a run's distance, which has no target
    weight: target.targetWeight != null ? convertWeight(Number(target.targetWeight), target.targetUnit || 'lb', defaultUnit) : weight,
    reps: target.targetReps ?? reps, // a range opens at its lower end
    durationSeconds: target.targetSeconds ?? durationSeconds,
  };
}

// A target (or a routine's step, with one for each set) as it reads in `unit`, whatever it was written in, for
// showing it. What is stored stays as written until somebody types over it. Half of one routine in kilos and the
// other in pounds read "9 × 12, 11.5 × 10, 30 × 8 kg" (2.7's end user test, TMR-F7).
export function targetIn(target, unit) {
  if (!target || !unit) return target;
  const weighed = target.targetWeight != null && (target.targetUnit || 'lb') !== unit;
  const sets = target.targetSets?.map((t) => targetIn(t, unit));
  if (!weighed && !sets?.some((t, i) => t !== target.targetSets[i])) return target;
  return {
    ...target,
    ...(weighed ? { targetWeight: convertWeight(Number(target.targetWeight), target.targetUnit || 'lb', unit), targetUnit: unit } : {}),
    ...(sets ? { targetSets: sets } : {}),
  };
}

// Whether a set counts: toward set and rep totals, targets, and as somewhere to start the next one. All but a
// warm-up (V195), which is done to get ready and says nothing about what somebody can lift. The workout it is
// in still counts as a workout, and its time as time. Mirrors SetMeasures.java#isWorkingSet.
export function isWorkingSet(set) {
  return set != null && set.warmup !== true;
}

// Only the warm-ups of these sets, unmarked: for a step in a routine's warm-up, where they are the sets to
// start from (computePrefillDraft).
export function warmupsAsSets(sets) {
  return (sets ?? []).filter((set) => !isWorkingSet(set)).map((set) => ({ ...set, warmup: false }));
}

// Whether a set has a number to show or start from: its time, its reps, or a load. One saved with none of
// them has none, and a load of 0 is only "bodyweight", so without reps it says nothing either: it stood
// as "Last time" over the workout before it that had reps (Duet, 2026-12-25). Nor does a warm-up have one:
// "Last time" is there to be beaten. Mirrors
// SetMeasures.java#hasNumbers (shared cases).
export function setHasNumbers(set) {
  if (!isWorkingSet(set)) return false;
  return set.durationSeconds != null || !set.repsNotRecorded || (!set.weightNotRecorded && Number(set.weight) !== 0);
}

// Epley collapses to 0 at weight 0 regardless of reps, so a bodyweight set (no added
// load) would always tie every other bodyweight set instead of reps actually mattering.
// Reps are the only real signal of performance with zero added weight, so compare on
// reps directly in that case. Mirrors SetMeasures.java#comparableLb (shared cases).
//
// Numeric, not `=== 0`: the server compares a DECIMAL, and a weight that reached here as the string
// "0" (a form field, a CSV-shaped value) is still a bodyweight set.
export function comparableLb(weight, reps, unit) {
  if (Number(weight) === 0) return reps;
  return toLb(epley(weight, reps), unit || 'lb');
}

// THE number a set is ranked by for the est.-1RM record, whichever measure it uses. Mirrors
// SetMeasures.java#comparableValue, pinned by the shared set-measure cases.
//
// ⚠️ Not enough on its own to rank two sets: 35 reps at bodyweight is 35 here and 25 lb x 8 is 31.7. Compare
// whole sets with outranks() below.
//
// Every comparison this feeds is within ONE exercise, and an exercise has exactly one measure, so
// seconds are never weighed against pounds. For a hold the value is the duration and added load
// deliberately does not enter it: a load-adjusted hold would need the person's bodyweight, which
// the app doesn't store. Load is surfaced as its own "Heaviest load held" record instead.
export function comparableValue(set) {
  if (set == null) return null;
  if (isAssisted(set)) return 0 - weightLb(set);
  if (set.durationSeconds != null) return set.durationSeconds;
  return comparableLb(set.weight, set.reps, set.unit);
}

// Whether a set competes for the records ranked by comparableValue (est. 1RM, Longest time, and so
// any PR flag that reads it). A weight not recorded (a timed routine's step saved by someone with
// no weight to use, phase 5) knows only its reps. A Countdown's hold DOES rank on its time (Nate,
// Dec 8: the review lets the time be lowered, so one left as it is was held for the whole
// countdown). A lift with 0 reps never does: it is a failed attempt, and 1,000 lb x 0 took "New PR!" for
// top weight and est. 1RM (Duet, 2026-12-25). Nor does a warm-up. Mirrors SetMeasures.java#ranksOnValue, pinned by the
// shared "ranks" cases.
export function ranksOnValue(set) {
  return isWorkingSet(set) && !set.weightNotRecorded && !set.repsNotRecorded && didWork(set);
}

// A hold carries reps 0, so its time is what says it was done.
function didWork(set) {
  return set.durationSeconds != null || Number(set.reps) > 0;
}

// Whether a set competes for the records ranked by its LOAD (top weight, Heaviest load held) and
// counts toward volume. A Countdown's load is real; an unrecorded weight, or one never lifted (0 reps),
// is not. Mirrors SetMeasures.java#ranksOnWeight.
export function ranksOnWeight(set) {
  return isWorkingSet(set) && !set.weightNotRecorded && !set.repsNotRecorded && didWork(set);
}

// Seconds of work a set records: a hold's duration, or the time a timed routine's rep step took
// (elapsedSeconds). What Active time sums. Mirrors SetMeasures.java#activeSeconds.
export function activeSeconds(set) {
  return Number(set?.durationSeconds ?? set?.elapsedSeconds ?? 0) || 0;
}

// ⚠️ `isPrSet` used to live here: a +-0.5 TIE against the all-time best, answering "is this my
// best" for the Log screen's PR pill. It is gone, deliberately, and should not come back.
//
// It was the third of three "is this a PR" predicates, and the only one asking a different
// question -- so hitting your best three times pilled three rows on the Log screen and badged one
// on History. It also only ever knew about est. 1RM, so a top-weight record went unmarked there.
// Every record mark in the app now comes from historyPrFlags.js#buildHistoryPrFlags (strict `>`
// against the running best), which the celebration's prDetection.js#setPrTypes shares its maths
// with. See .claude/rules/log-screen.md.

// "Is (value, tiebreak) a better record than the incumbent?" -- StatsService#isBetter, the ONE rule:
// higher, or equal with the heavier load (the record's own second measure). Used to NAME a record
// (the PRs board, the summary's best) and, since Dec 20, 2026, to DETECT an est. 1RM one too
// (prDetection.js, historyPrFlags.js): Nate asked for one rule after 100 lb x 8, which ties 95 lb x 10
// at 126.7, held the PRs board's record but got no celebration (trends.md, "A tie goes to the heavier
// load"). A full tie (an exact repeat) is never better, so repeating your best is never a record.
export function isBetterRecord(value, tiebreak, bestValue, bestTiebreak) {
  return value > bestValue || (value === bestValue && Number(tiebreak) > Number(bestTiebreak));
}

// What decides between two sets of equal comparableValue: the heavier load, or on an assisted machine more reps.
export function rankTiebreak(set) {
  return isAssisted(set) ? Number(set.reps) : weightLb(set);
}

// Whether a value can be a record at all: more than nothing, which help from a machine never is.
export function canBeRecord(value, set) {
  return Number.isFinite(value) && (value > 0 || isAssisted(set));
}

// Reps with nothing added: ranked by a rep count, where a loaded lift is ranked by pounds. Not on an assisted
// machine, where 0 is the least help of all.
export function isBodyweightReps(set) {
  return set != null && !isAssisted(set) && set.durationSeconds == null && Number(set.weight) === 0;
}

// Whether `set` is a better set of an exercise than `best`: the one ranking of whole sets, behind the PRs
// board, the Best card and a chart's dots. A set with weight on it is above any set of reps without, however
// many (Nate, Dec 26, 2026: 35 pull-ups held the board over 25 lb x 8, a rep count beating pounds). Most reps
// at bodyweight is a record of its own (prDetection.js#beatsPrior). Mirrors SetMeasures.java#outranks, pinned
// by the shared "outranks" cases.
export function outranks(set, best) {
  const repsOnly = isBodyweightReps(set);
  if (repsOnly !== isBodyweightReps(best)) return !repsOnly;
  return isBetterRecord(comparableValue(set), rankTiebreak(set), comparableValue(best), rankTiebreak(best));
}
