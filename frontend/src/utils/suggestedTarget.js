import { isAssistedLoad } from './exerciseLoad';
import { FIELD_LIMITS } from './fieldLimits';
import { convertWeight, isWorkingSet, lbE7 } from './formulas';

// The next step up, for somebody who did everything they aimed for last time (Nate, 2026-12-26: "Try
// 162.5 lb" in the Target card). An offer, never an instruction: the set still opens at the target, and
// only a tap moves it. Worked out here from numbers this device holds, so it is the same with no signal.
//
//   - Every planned set, at the target's weight and reps or more, in the last workout. Warm-ups and sets
//     with an unknown number don't count.
//   - One step up is the person's own weight step (App settings, Steppers). Where that is more than a
//     tenth of the weight, which is most light dumbbells, it is one more rep instead.
//   - From what they really did in all of those sets, when that was more than the target.
//   - Nothing on a harder day or after a long break. Huddle never suggests going down.
//   - One target for every set. Where the sets differ there is no single number to offer.
//
// Not for an assisted machine, whose number is help: more of it is easier.
const TOO_BIG_A_STEP = 0.1;
const LONG_BREAK_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;

const round2 = (n) => Math.round(n * 100) / 100;

// `target` is timedSteps.js#stepTarget's. Answers null, or { from, to, hit: { sets, reps } } where from
// and to are { weight, reps, unit }.
export function suggestTarget({ target, lastSession, weightStep, unit, loadType, now = Date.now() }) {
  const [aim] = target?.sets ?? [];
  if (!aim || target.differ || isAssistedLoad(loadType)) return null;
  const from = { weight: Number(aim.targetWeight), reps: aim.targetReps, unit: aim.targetUnit || 'lb' };
  if (!(from.weight > 0) || !(from.reps > 0) || !(weightStep > 0)) return null;

  const began = new Date(lastSession?.startedAt ?? NaN).getTime();
  if (!(now - began < LONG_BREAK_DAYS * DAY_MS)) return null;

  const sets = lastSession.sets.filter((set) => isWorkingSet(set) && !set.weightNotRecorded && !set.repsNotRecorded);
  const hits = sets.filter((set) => reached(set, from));
  // With no number of sets planned, every set they did is the plan.
  const planned = target.count ?? sets.length;
  if (planned === 0 || hits.length < planned) return null;

  // The lightest of their best sets, one for each planned: what they have shown they can do every time.
  const best = hits.sort((a, b) => lbE7(b.weight, b.unit || 'lb') - lbE7(a.weight, a.unit || 'lb') || b.reps - a.reps).slice(0, planned);
  const did = best.at(-1);
  const aimed = convertWeight(from.weight, from.unit, unit);
  const base = Math.max(aimed, convertWeight(Number(did.weight), did.unit || 'lb', unit));

  let to = { weight: round2(base + weightStep), reps: from.reps, unit };
  if (weightStep / base > TOO_BIG_A_STEP) {
    to = base === aimed ? { ...from } : { weight: base, reps: from.reps, unit };
    to.reps = Math.min(...best.map((set) => set.reps)) + 1;
  }
  if (to.weight > FIELD_LIMITS.maxWeight || to.reps > FIELD_LIMITS.maxReps) return null;
  return { from, to, hit: { sets: planned, reps: from.reps } };
}

// In the set's own unit, where the stepper put it: 100 lb opens as 45.5 kg, and 45.5 kg is a hit.
function reached(set, { weight, reps, unit }) {
  const own = set.unit || 'lb';
  return set.reps >= reps && Number(set.weight) >= convertWeight(weight, unit, own);
}

// "Try 162.5 lb", or "Try 11 reps" where only the reps go up.
export function suggestionLabel({ from, to }) {
  return isMoreWeight({ from, to }) ? `Try ${to.weight} ${to.unit}` : `Try ${to.reps} reps`;
}

// How much it went up, for the tag beside the new target: "+2.5", "+1 rep".
export function suggestionGain({ from, to }) {
  if (isMoreWeight({ from, to })) return `+${round2(to.weight - convertWeight(from.weight, from.unit, to.unit))}`;
  const reps = to.reps - from.reps;
  return `+${reps} ${reps === 1 ? 'rep' : 'reps'}`;
}

function isMoreWeight({ from, to }) {
  return to.weight > convertWeight(from.weight, from.unit, to.unit);
}
