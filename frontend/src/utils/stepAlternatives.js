// Alternatives in a routine: the exercises that can stand in for a step's own, and the one each person
// does (RoutineExerciseDto's `alternatives`, `chosen`, `alternativeTargets`; V182 to V184).
//
// The server keeps a step's own exercise and target in the fields they have always been in, so a build
// from before alternatives plays the routine as written. This file is the ONE place that puts a choice on
// top of them. Everything that shows or runs a self-paced routine reads the step it returns, whose
// `exerciseId`, `exerciseName` and target are what the person DOES, so no screen has to know there was a
// choice. Whoever writes the routine (the builder) reads `writtenStep`.
//
// A choice comes from two places, the nearer one winning:
//   today     Swap, in the routine under way (`run.swaps`, by step index)
//   standing  "Which one will you do?" and "Keep for next time" (`step.chosen`), until it is changed
//
// `instead` is always { exerciseId, exerciseName, trackingType }. The step's own exercise is a valid one:
// it is how somebody who usually does another goes back for a day.
//
// Pure. The timed player's steps hold everyone at once, so it has its own reader below (`doingAt`).

import { resolveExerciseId } from '../lib/exerciseIdMap';
import { overPlan, withPlan } from './planTargets';

const same = (a, b) => a != null && b != null && String(a) === String(b);
const isHold = (exercise) => exercise?.trackingType === 'duration';

/** The step as the routine has it, whatever this person does there. */
export const writtenStep = (step) => step?.written ?? step;

export const asInstead = ({ exerciseId, exerciseName, trackingType }) => ({ exerciseId, exerciseName, trackingType: trackingType ?? null });

export const hasAlternatives = (step) => (writtenStep(step)?.alternatives?.length ?? 0) > 0;

/**
 * The tip for an exercise done at a step: its own, where the routine gives it one, else the step's. "Hands on the
 * floor" is wrong under an incline push-up. A step's tip can be its sets and reps, so it stays where there is no other.
 */
export function noteFor(step, exerciseId) {
  const other = step?.alternatives?.find((a) => same(a.exerciseId, exerciseId));
  return other?.note?.trim() || step?.note || null;
}

/** What the person does at a step when they don't swap: their choice, else the routine's exercise. */
export function standingChoice(step) {
  const written = writtenStep(step);
  return asInstead(written.chosen ?? written);
}

/** The step as its person does it, with their target for that exercise, or the plan's (utils/planTargets.js). */
export function stepAsDone(step, today = null) {
  const written = writtenStep(step);
  const aimed = withPlan(written);
  const instead = today ?? written?.chosen;
  if (!instead || same(instead.exerciseId, written.exerciseId)) return aimed === written ? written : { ...aimed, written };
  return {
    ...aimed,
    ...asInstead(instead),
    ...targetInstead(aimed, instead),
    insteadOf: { exerciseId: written.exerciseId, exerciseName: written.exerciseName },
    note: noteFor(written, instead.exerciseId),
    written,
  };
}

// Their own target for that exercise. With none, the sets and reps they aim for at the step's own carry
// over, never the weight: 12 knee push-ups is a fair start, and a bench press's weight on dumbbells is
// not. Reps mean nothing to a hold, nor seconds to reps, so between those only the sets carry.
function targetInstead(aimed, instead) {
  const theirs = aimed.alternativeTargets?.find((t) => same(t.exerciseId, instead.exerciseId));
  const repsCarry = isHold(aimed) === isHold(instead);
  if (theirs) {
    const { targetWeight = null, targetReps = null, targetRepsMax, targetUnit = null, targetSets = null, targetSetCount = null } = theirs;
    const own = { targetWeight, targetReps, targetRepsMax, targetUnit, targetSets, targetSetCount };
    const planned = repsCarry ? overPlan(own, aimed.plan) : null;
    return { ...(planned ?? own), ownTarget: true, planTarget: planned != null };
  }
  return carriedTarget(aimed, repsCarry);
}

export function carriedTarget({ targetReps, targetRepsMax, targetSets, targetSetCount }, repsCarry) {
  const repsOnly = (t) => ({ targetWeight: null, targetUnit: null, targetReps: t.targetReps ?? null, targetRepsMax: t.targetRepsMax });
  return {
    ...repsOnly(repsCarry ? { targetReps, targetRepsMax } : {}),
    targetSets: repsCarry ? (targetSets?.map(repsOnly) ?? null) : null,
    targetSetCount: targetSetCount ?? null,
  };
}

/** A routine as its person does it. The same object when they do every step as written. */
export function routineAsDone(routine, swaps = null) {
  if (!routine?.exercises) return routine;
  let changed = false;
  const exercises = routine.exercises.map((step, index) => {
    const today = swaps?.[index];
    // Swapped to an exercise made with no signal: its real id once it has one.
    const done = stepAsDone(step, today && { ...today, exerciseId: resolveExerciseId(today.exerciseId) });
    if (done !== step) changed = true;
    return done;
  });
  return changed ? { ...routine, exercises } : routine;
}

/**
 * What a sheet offers at a step: the routine's exercise, its alternatives in order, then the one the
 * person does when it is neither (picked from all exercises, or taken off the routine since).
 */
export function stepOptions(step, doing = null) {
  const written = writtenStep(step);
  const options = [{ ...asInstead(written), note: null, own: true }];
  for (const other of written.alternatives ?? []) options.push({ ...asInstead(other), note: other.note ?? null, own: false });
  for (const theirs of [written.chosen, doing]) {
    if (theirs && !options.some((o) => same(o.exerciseId, theirs.exerciseId))) options.push({ ...asInstead(theirs), note: null, own: false });
  }
  return options;
}

/** "or Knee Push-up, Incline Push-up", or null. */
export function alternativesLine(step) {
  const names = (writtenStep(step)?.alternatives ?? []).map((a) => a.exerciseName);
  return names.length > 0 ? `or ${names.join(', ')}` : null;
}

// ## In the timed player (utils/timedPlay.js)
//
// One run holds everyone's steps, so each step carries, by person, the exercise they chose (`chosen`) and
// their targets for exercises other than its own (`otherTargets`), beside `targets` for its own. Swaps are
// the run's (`run.swaps[personId][step index]`), not the step's: a phone following somebody else's run
// takes that run's steps afresh every second, and must not lose its own person's swap with them.

/** What one person does at a step of the run: { exerciseId, exerciseName, trackingType, target, insteadOf }. */
export function doingAt(run, index, personId) {
  const step = run?.steps?.[index];
  if (!step) return null;
  const instead = run.swaps?.[personId]?.[index] ?? step.chosen?.[personId];
  const own = step.targets?.[personId] ?? null;
  if (!instead || same(instead.exerciseId, step.exerciseId)) return { ...asInstead(step), target: own, insteadOf: null };
  return {
    ...asInstead(instead),
    target: targetFor(step, personId, instead),
    insteadOf: step.exerciseName ?? null,
  };
}

/** One person's target at a step of the run, were they to do this exercise. */
export function targetFor(step, personId, exercise) {
  const own = step.targets?.[personId] ?? null;
  if (same(exercise.exerciseId, step.exerciseId)) return own;
  const theirs = step.otherTargets?.[personId]?.[exercise.exerciseId];
  if (theirs) return theirs;
  if ((own?.reps == null && !own?.plan) || isHold(step) !== isHold(exercise)) return null;
  const { weight: _weight, unit: _unit, ...reps } = own;
  return { weight: null, unit: null, ...reps };
}

/**
 * The step as the screen shows it to these people: the exercise MOST of them do, the routine's own on a
 * tie, which on your own phone is simply yours. `targets` are for what each of them does, and `doing` says
 * what that is, so whoever does another has it named on their own tile. The step itself, untouched, when
 * they all do it as written.
 */
export function shownStep(run, index, personIds) {
  const step = run?.steps?.[index];
  if (!step) return null;
  const doing = Object.fromEntries(personIds.map((personId) => [personId, doingAt(run, index, personId)]));
  const all = Object.values(doing);
  if (all.every((d) => d.insteadOf == null)) return step;
  const doingIt = (id) => all.filter((d) => same(d.exerciseId, id)).length;
  let most = asInstead(step);
  for (const one of all) if (doingIt(one.exerciseId) > doingIt(most.exerciseId)) most = asInstead(one);
  const targets = { ...step.targets };
  for (const personId of personIds) {
    if (doing[personId].target) targets[personId] = doing[personId].target;
    else delete targets[personId];
  }
  const note = noteFor(step, most.exerciseId);
  return { ...step, ...most, note, insteadOf: same(most.exerciseId, step.exerciseId) ? null : step.exerciseName, targets, doing };
}

/** The run with one person doing `instead` at these steps. */
export function swapSteps(run, personId, indexes, instead) {
  const forPerson = { ...(run.swaps?.[personId] ?? {}) };
  for (const index of indexes) forPerson[index] = asInstead(instead);
  return { ...run, swaps: { ...(run.swaps ?? {}), [personId]: forPerson } };
}

/**
 * Swap while playing: from this step on, in every round still to come. Rounds already done keep the
 * exercise they were done with, and so does one saved from the Log page.
 */
export function swapFrom(run, personId, index, instead) {
  const base = run.steps[index]?.baseIndex ?? index;
  const indexes = run.steps
    .map((step, i) => ({ i, base: step.baseIndex ?? i }))
    .filter(({ i, base: b }) => b === base && i >= index && !run.results?.[i]?.[personId]?.set)
    .map(({ i }) => i);
  return swapSteps(run, personId, indexes, instead);
}
