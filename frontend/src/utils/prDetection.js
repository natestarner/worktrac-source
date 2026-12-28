import { hasDistance } from './distance';
import { canBeRecord, comparableValue, distanceMeasure, isAssisted, isBetterRecord, isBodyweightReps, rankTiebreak, ranksOnValue, ranksOnWeight, speedMeasure, weightLb } from './formulas';
import { formatSetSpaced } from './formatSet';
import { CELEBRATED_PR_TYPES, SET_PR_TYPES } from '../components/trends/exerciseMetrics';

// Which records a set just set. ONE derivation, three consumers: the celebration overlay
// (ExerciseDetail#handleLogSet), History's per-set badges (historyPrFlags.js) and the Log screen's
// "close to a PR" hint. They ask the same question against different prior bests -- "everything
// before this set", for a value of "before" that each consumer supplies.
//
// ## Why this runs on the client
//
// The celebration used to read the server's `isPR` off the log-set response. That response never
// arrives while hard-offline (the mutation never settles), arrives with `data === undefined` under
// lie-fi, and after a reload the outbox replay has no component observer at all -- so a PR set in a
// gym basement was never celebrated, and after a reload was never celebrated even once the write
// landed. Detection here runs at DISPATCH, off values the client already holds, so it fires
// identically in every connectivity mode. That is one code path, not a connectivity branch.
//
// ## The predicates this does and does not replace
//
// Still strict `>` against the prior best, matching WorkoutSetService#insertSetAndDetectPr, which
// remains the backend's own answer for its own purposes. formulas.js#isPrSet -- a +-0.5 TIE that
// answered "is this my best" for the Log screen's pill -- has been removed; every record mark in
// the app is now strict `>`, and this file and historyPrFlags.js share their maths through
// SET_MEASURE_VALUE below. See .claude/rules/log-screen.md.
//
// ## Applicability is self-guarding -- do not add a bodyweightOnly flag here
//
// Every measure requires `value > 0`, and that single rule makes the meaningless cases impossible
// without the caller having to classify the exercise:
//
//   bodyweight lift  weight 0, so toLb(weight) is 0                          -> heaviest never fires
//   failed set       0 reps at weight 0 -> comparable 0                      -> nothing fires
//
// An assisted machine is the one exception (formulas.js#canBeRecord): its help counts below zero, and 0 is the best.
//
// Session volume is deliberately NOT one of these set measures and is not decided in this file: it
// is measured in each exercise's own unit (pounds, reps or seconds) and has its own first-workout
// rule, and both live in sessionVolume.js -- the one definition the server's SessionVolume.java is
// pinned to.
//
// It also gets the transition right in the one direction that matters: the first time someone puts
// 10 lb on a previously-bodyweight pull-up, 10 > 0 and a top-weight PR fires, which is correct and
// is exactly the moment worth marking.

// The single number each SET-level celebrated measure ranks on, in a unit-normalized form.
// comparableValue already carries the weight-0 -> reps and hold -> seconds substitutions.
//
// EXPORTED because historyPrFlags.js ranks on exactly the same numbers. It used to hold a
// byte-identical copy with a comment on each saying it mirrored the other, which is a rule two
// files have to keep by hand. The two functions stay separate -- they differ in what "prior best"
// means -- but the MATHS is one table. See .claude/rules/log-screen.md.
// A set that does not rank on a measure (a weight not recorded, a Countdown's time: formulas.js
// ranksOnValue / ranksOnWeight, phase 5) has no value on it -- null, which every caller already
// reads as "takes nothing".
export const SET_MEASURE_VALUE = {
  est1rm: (set) => (ranksOnValue(set) ? comparableValue(set) : null),
  heaviest: (set) => (ranksOnWeight(set) && !isAssisted(set) ? weightLb(set) : null),
  longestDistance: (set) => (ranksOnValue(set) ? distanceMeasure(set) : null),
  bestPace: (set) => (ranksOnValue(set) ? speedMeasure(set) : null),
};

const DISTANCE_TYPES = new Set(['longestDistance', 'bestPace']);

// Whether a new best on `type` is a record to celebrate and badge, or only a number to beat next time.
//
//   - A set with a distance is judged on its distance and pace alone. A longer run is nearly always a
//     longer time and the most volume as well, and four badges for one good run says less than one.
//     Its time, load and volume still raise those bests, so a run without a distance is held to them.
//   - The first set with a distance is a starting mark, never a record, however long the exercise has
//     been logged: there was no distance before it to beat. The same as volume's first workout.
export function isRecordMark(type, set, prior) {
  return DISTANCE_TYPES.has(type) ? prior != null : !hasDistance(set);
}

// Which set-level records this set takes, given the bests BEFORE it.
//
// The one rule for "does this set take the record", shared with historyPrFlags.js so the
// celebration and History's badge can never disagree. est. 1RM: higher, or equal at a heavier load
// (formulas.js#isBetterRecord, the rule the PRs board names its record by; Nate, Dec 20, 2026).
// Top weight stays strictly heavier: an equal weight for more reps is not celebrated (left alone
// on purpose, Duet's loop 1).
//
// `bests` holds the best before this set on each measure, null or missing for none. est. 1RM keeps two, because
// reps at bodyweight and pounds are never compared (formulas.js#outranks): `est1rm` with its `est1rmTiebreak`,
// and `bodyweightReps`.
//
//   - The first set with weight on takes the record, as it takes Top weight.
//   - The first bodyweight set of an exercise already done with weight is a starting mark, not a record: it is
//     usually a warm-up. From the next one on, more reps is Most reps.
export function beatsPrior(type, value, set, bests) {
  if (type === 'est1rm' && isBodyweightReps(set)) {
    return bests.bodyweightReps == null ? bests.est1rm == null : value > bests.bodyweightReps;
  }
  const prior = bests[type];
  if (prior == null) return true;
  return type === 'est1rm' ? isBetterRecord(value, rankTiebreak(set), prior, bests.est1rmTiebreak) : value > prior;
}

// `priorBests` is `{ best, bodyweightReps, heaviestLb, distance, speed }`: the exercise's best set, the most reps
// done at bodyweight, and the rest as numbers. null/undefined on a measure means "nothing logged on it yet". A missing prior is treated as beatable, so a genuine first set is reported;
// callers that want to present that differently ask isFirstEver() rather than getting a quieter
// answer from here. Returned in CELEBRATED_PR_TYPES precedence order so every consumer renders a
// given combination the same way round.
export function setPrTypes(set, priorBests) {
  if (!set) return [];
  const best = priorBests?.best;
  const bestIsReps = isBodyweightReps(best);
  const priors = {
    est1rm: best == null || bestIsReps ? null : comparableValue(best),
    est1rmTiebreak: best == null || bestIsReps ? null : rankTiebreak(best),
    bodyweightReps: priorBests?.bodyweightReps ?? (bestIsReps ? best.reps : null),
    heaviest: priorBests?.heaviestLb,
    longestDistance: priorBests?.distance,
    bestPace: priorBests?.speed,
  };
  return SET_PR_TYPES.filter((type) => {
    const value = SET_MEASURE_VALUE[type](set);
    if (value == null || !canBeRecord(value, set)) return false;
    return isRecordMark(type, set, priors[type]) && beatsPrior(type, value, set, priors);
  });
}

// True when nothing has ever been logged for this exercise. The first set of anything is
// technically a record on every measure at once, which is a baseline rather than an achievement --
// the overlay says "first time" and skips the confetti instead of claiming three PRs.
export function isFirstEver(priorBests) {
  return priorBests?.best == null;
}

// ## The first workout an exercise is done in is quiet, and that needs CERTAINTY, not an absence
//
// A first workout has nothing to beat but itself, so a new person's first day used to be a pop-up on
// nearly every set. Now it sets the starting marks and raises no card (Nate, 2026-12-27); "New PR!" is
// for beating a workout before this one.
//
// isFirstEver() answers "has THIS DEVICE seen a best", and that is not the same question as "has
// this person ever logged it". A Free household's device holds 90 days of History, and offline the
// server summary is unavailable or a cached answer from an earlier day -- so "nothing found" can be
// a deadlift from five months ago. Going quiet then would swallow a real PR, which is the one thing a
// celebration change may never do. So it needs the SERVER to have said "no earlier workout" on this
// visit: the summary is computed over full history even on Free (billing.md, "PR detection uses full
// history even on Free"). Anything short of that -- offline, lie-fi, cold start, a revalidation still
// in flight -- falls back to the ordinary "New PR!", as every first set showed before any of this. That
// fallback is on the register in .claude/rules/resilience.md; it is keyed on the READ's state, never
// on connectivity.

// `query` is the TanStack summary query's { status, fetchStatus, data }.
const settled = (query) => query?.status === 'success' && query.fetchStatus === 'idle' && query.data != null;

export function summaryConfirmsNeverLogged(query) {
  return settled(query) && query.data.best == null && query.data.heaviestWeightLb == null;
}

export function isCertainFirstEver(priorBests, serverConfirmsNeverLogged) {
  return isFirstEver(priorBests) && priorBests?.heaviestLb == null && serverConfirmsNeverLogged === true;
}

// The same certainty once some of this workout's sets are in: "Last time" leaves out the workout on
// screen, so none means there was no workout before it.
export function summaryConfirmsNoneEarlier(query) {
  return settled(query) && query.data.lastSession == null;
}

// The set on the "Your first set in Huddle!" card, as a person would say it. Bodyweight reads
// "10 reps" rather than formatSetSpaced's compact "BW × 10" -- this is a sentence on a card, not a
// pill in a list.
export function startingMarkText(set) {
  if (set?.durationSeconds == null && !(Number(set?.weight) > 0)) {
    return `${set.reps} ${set.reps === 1 ? 'rep' : 'reps'}`;
  }
  return formatSetSpaced(set);
}

export { CELEBRATED_PR_TYPES };
