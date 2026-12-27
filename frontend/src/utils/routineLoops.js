import { formatTarget } from './formatSet';
import { groupsOf, isTimedRoutine, stepTarget } from './timedSteps';

// Supersets and circuits in a SELF-PACED routine: a group of exercises to go around by hand. Nothing here
// moves anybody (Nate, Dec 27: "Are you sure you want to automatically move someone to the next exercise?").
// It only says where Next leads and when the rest starts. Pure; a step is its place in the routine, and
// `logged[i]` how many sets are logged at each.

/**
 * The group the step at `index` is in, or null: { steps, rounds, name, circuit, around }. `around` is false
 * where there is nothing to go around: one exercise, or one at a time.
 */
export function loopAt(routine, index) {
  if (!routine || isTimedRoutine(routine)) return null;
  const group = groupsOf(routine).find((g) => g.circuit && g.steps.some((s) => s.index === index));
  if (!group || group.rounds < 2) return null;
  return {
    steps: group.steps.map((s) => s.index),
    rounds: group.rounds,
    name: group.name,
    circuit: group.circuit,
    around: !group.circuit.oneAtATime && group.steps.length > 1,
  };
}

/** A routine's groups to go around, in order. */
export function loopsOf(routine) {
  const all = (routine?.exercises ?? []).map((_, i) => loopAt(routine, i));
  return all.filter((loop, i) => loop?.around && loop.steps[0] === i);
}

/**
 * What a person aims for at a step (timedSteps.js#stepTarget): in a group its rounds are the number of sets,
 * and with no weight or reps to aim for there is nothing the rounds don't already say.
 */
export function targetAt(routine, index, step, exercise) {
  const loop = loopAt(routine, index);
  const target = stepTarget(loop && step ? { ...step, targetSetCount: loop.rounds } : step, exercise);
  return loop && target && target.sets.every((set) => formatTarget(set) == null) ? null : target;
}

/**
 * Where Next goes around a group: { index, ready }, the next exercise with rounds left, from the last back to
 * the first. `ready`: this one is not behind it, so it is time to go. Null when everyone else in it has all
 * their rounds.
 */
export function nextAround(loop, index, logged) {
  const at = loop.steps.indexOf(index);
  const others = [...loop.steps.slice(at + 1), ...loop.steps.slice(0, at)].filter((i) => logged[i] < loop.rounds);
  if (others.length === 0) return null;
  return { index: others[0], ready: logged[index] >= Math.min(...others.map((i) => logged[i])) };
}

/**
 * Whether a set logged at `index` starts the rest, `logged` with it counted. Outside a group it always does; in
 * one it does at the last exercise, when it completes a round, or when the same exercise is simply done again.
 */
export function restsAfter(routine, index, logged) {
  const loop = loopAt(routine, index);
  if (!loop?.around) return true;
  const fewest = Math.min(...loop.steps.filter((i) => i !== index).map((i) => logged[i]));
  const isLast = index === loop.steps[loop.steps.length - 1];
  return isLast || fewest >= logged[index] || logged[index] - fewest > 1;
}
