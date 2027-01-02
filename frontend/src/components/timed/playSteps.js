// The routine's steps as the player runs them (phase 4): a snapshot taken at Start, so editing the
// routine mid-run changes nothing in the run (the plan's "Routine edited mid-run"). Each step carries
// its shared settings and every person's OWN targets.
//
// Each person's targets come from THEIR copy of the routine (their Routines list: RoutineDto carries
// the requesting person's targets, routine_step_targets), never from the starter's -- a child must
// never be handed a parent's weight (plan, Phase 2: "Targets someone hasn't set"). Those lists are
// warmed for every person (offlineCacheWarm), so this works with no signal. A person whose list isn't
// on the device gets no target, and the review (phase 5) falls back to their own last weight.

import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import { countsSets, isCircuit, groupsOf, hasCircuits, needsTime, restAfterCircuit, restOf, roundRestOf, roundTargets, roundsAt, sectionOf } from '../../utils/timedSteps';
import { convertWeight } from '../../utils/formulas';
import { repRange } from '../../utils/formatSet';
import { routineForSlot } from '../../utils/programNumbers';
import { isBodyweightLoad, loadTypeOf } from '../../utils/exerciseLoad';
import { withPlan } from '../../utils/planTargets';
import { asInstead, stepAsDone, writtenStep } from '../../utils/stepAlternatives';

// The reps the routine itself asks for (utils/planTargets.js) are shown to someone with none of their own, and
// kept apart, as `plan`: the review still asks them for theirs, and never saves somebody else's reps (Duet run,
// Dec 8: Max was shown, then saved, Nate's 10 reps and earned a PR for them).
//
// A 0 is read the way the review reads it (timedReview.js#reviewRows): 0 reps is no reps, and 0 on an
// exercise that takes a weight is no weight (nobody aims for "0 lb" on a bench). The player showed "0
// lb" for a 0 x 0 bench target that the review then asked numbers for (Duet, Dec 13).
function targetOf(step, exercise, planned = step?.planTarget === true) {
  if (!step || step.ownTarget === false) return null;
  const weightless = exercise?.trackingType === 'duration' || isBodyweightLoad(loadTypeOf(exercise));
  const rawWeight = step.targetWeight ?? null;
  const weight = rawWeight != null && (Number(rawWeight) > 0 || weightless) ? rawWeight : null;
  const { low, high } = repRange(step);
  const reps = low > 0 ? { reps: low, ...(high != null ? { repsMax: high } : {}) } : null;
  if (weight == null && reps == null) return null;
  const load = { weight, unit: weight == null ? null : (step.targetUnit ?? null) };
  return planned && reps ? { ...load, reps: null, plan: reps } : { ...load, reps: null, ...reps };
}

/** `routinesOf` below where the run counts in somebody's program: `slotOf(personId)` is the workout it is for them, or nothing. That week's numbers go over their targets. */
export function routinesDoing(slotOf) {
  return (personId) => {
    const slot = slotOf(personId);
    const programs = queryClient.getQueryData(queryKeys.programs(personId));
    return queryClient.getQueryData(queryKeys.routines(personId))?.map((routine) => routineForSlot(routine, slot, programs));
  };
}

// `routine` is the starter's copy (the active person's list); `personIds` everyone in the run.
// `routinesOf(personId)` reads that person's Routines list (the query cache, by default). `unit` is the household's.
export function buildPlaySteps(
  routine,
  personIds,
  routinesOf = (id) => queryClient.getQueryData(queryKeys.routines(id)),
  exerciseOf = (id) => (queryClient.getQueryData(queryKeys.exercises()) ?? []).find((e) => String(e.id) === String(id)),
  unit = null,
) {
  // A target written before the household changed its units reads in the ones it uses now, as Log's do.
  const aimOf = (...step) => {
    const target = targetOf(...step);
    if (!unit || target?.weight == null || !target.unit || target.unit === unit) return target;
    return { ...target, weight: convertWeight(Number(target.weight), target.unit, unit), unit };
  };
  const copies = {};
  for (const personId of personIds) {
    copies[personId] = (routinesOf(personId) ?? []).find((r) => r.id === routine.id) ?? null;
  }
  const built = (routine.exercises ?? []).map(writtenStep).map((step, index) => {
    const rounds = roundsAt(routine, step);
    const targets = {};
    // Someone with a different target each round (V176): one per round, null for a round left blank.
    const byRound = {};
    // What each person does here instead, and their targets for exercises other than this one
    // (utils/stepAlternatives.js). Absent on a step nobody has either for.
    const chosen = {};
    const otherTargets = {};
    for (const personId of personIds) {
      const copy = copies[personId];
      // Matched by the step's stable id; by position only for a list from before step ids.
      const theirs =
        copy?.exercises?.find((s) => s.id != null && s.id === step.id) ??
        (step.id == null ? copy?.exercises?.[index] : null);
      const own = writtenStep(theirs);
      if (own?.chosen) chosen[personId] = asInstead(own.chosen);
      for (const { exerciseId } of own?.alternativeTargets ?? []) {
        const exercise = exerciseOf(exerciseId);
        const other = { ...stepAsDone(own, { exerciseId, trackingType: exercise?.trackingType }), exerciseId };
        const target = aimOf(other, exercise);
        const sets = roundTargets({ ...other, section: step.section }, rounds)?.map((set) => aimOf(set, exercise, other.planTarget === true)) ?? null;
        if (target || sets) (otherTargets[personId] ??= {})[other.exerciseId] = { target, sets };
      }
      const exercise = exerciseOf(step.exerciseId);
      const aimed = withPlan(own);
      const target = aimOf(aimed, exercise);
      if (target) targets[personId] = target;
      const sets = aimed?.ownTarget === false ? null : roundTargets(aimed, rounds);
      if (sets) byRound[personId] = sets.map((set) => aimOf(set, exercise, aimed.planTarget === true));
    }
    return {
      stepId: step.id ?? null,
      exerciseId: step.exerciseId,
      exerciseName: step.exerciseName ?? null,
      trackingType: step.trackingType ?? exerciseOf(step.exerciseId)?.trackingType ?? null,
      ...(step.alternatives?.length > 0 ? { alternatives: step.alternatives } : {}),
      ...(Object.keys(chosen).length > 0 ? { chosen } : {}),
      stepMode: step.stepMode ?? null,
      // A Countdown with no time runs as Until done; the start warned about it.
      durationSeconds: needsTime(step) ? null : (step.durationSeconds ?? null),
      restAfterSeconds: step.restAfterSeconds ?? null,
      note: step.note ?? null,
      section: sectionOf(step),
      circuitId: step.circuitId ?? null,
      // The step's place in the routine, the same in every round.
      baseIndex: index,
      targets,
      byRound,
      otherTargets,
    };
  });
  // Rounds and sections (the player hand-off): the warm-up once, each circuit of the workout its own number of
  // rounds, the cool-down once, each step played its own time with its own result. A round has its own targets
  // where the person planned them (V176), else the step's.
  const out = [];
  const play = ({ byRound, otherTargets, circuitId: _placed, ...step }, round, inCircuit) => {
    const targets = { ...step.targets };
    for (const [personId, sets] of round == null ? [] : Object.entries(byRound)) {
      if (sets[round - 1]) targets[personId] = sets[round - 1];
      else delete targets[personId];
    }
    const others = Object.entries(otherTargets).map(([personId, byExercise]) => [
      personId,
      Object.fromEntries(
        Object.entries(byExercise)
          .map(([id, { target, sets }]) => [id, sets && round != null ? sets[round - 1] : target])
          .filter(([, target]) => target),
      ),
    ]);
    out.push({ ...step, targets, ...(others.length > 0 ? { otherTargets: Object.fromEntries(others) } : {}), round, ...inCircuit });
  };
  // A Workout that is one plain group says nothing about circuits, and its run is what it was before them.
  const several = hasCircuits(routine);
  for (const group of groupsOf(routine, built)) {
    const circuit = several && group.circuit ? circuitOf(group) : null;
    for (const { step, round, rest } of turnsOf(group)) play(step, round, circuit ? { circuit, rest } : null);
  }
  return out;
}

// What the player needs to say where it is: which circuit, called what, and how many rounds (or sets).
function circuitOf(group) {
  const { circuit, index, single, loose, rounds, count, steps } = group;
  // The only one needs no name but its own: "Round 2 of 12".
  const name = count > 1 ? group.name : circuit.name?.trim() || null;
  return { index, count, name, single, loose, rounds, sets: countsSets(circuit, steps.length), counted: isCircuit(group) };
}

// The steps of one group in the order they play: [{ step, round, rest }], a round at a time, or every set of an
// exercise before the next one. `rest` is the one that follows, or null: { seconds, untilReady, before }, with
// `before` what it leads to ('step', 'round' or 'circuit').
function turnsOf({ circuit, steps, rounds, last }) {
  if (!circuit) return steps.map(({ step }) => ({ step, round: null, rest: null }));
  const each = Array.from({ length: rounds }, (_, r) => r + 1);
  const turns = circuit.oneAtATime
    ? steps.flatMap(({ step }) => each.map((round) => ({ step, round })))
    : each.flatMap((round) => steps.map(({ step }) => ({ step, round })));
  const restBefore = {
    step: (step) => restOf(step.restAfterSeconds),
    round: () => roundRestOf(circuit),
    circuit: () => (last ? null : restAfterCircuit(circuit)),
  };
  return turns.map((turn, i) => {
    const next = turns[i + 1];
    const again = next?.step === turn.step || (!circuit.oneAtATime && next?.round !== turn.round);
    const before = !next ? 'circuit' : again ? 'round' : 'step';
    const rest = restBefore[before](turn.step);
    return { ...turn, rest: rest && { ...rest, before } };
  });
}
