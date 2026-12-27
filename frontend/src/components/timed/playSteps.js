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
import { MAIN, needsTime, roundTargets, roundsOf, sectionOf, sectionRank } from '../../utils/timedSteps';
import { isBodyweightLoad, loadTypeOf } from '../../utils/exerciseLoad';
import { asInstead, writtenStep } from '../../utils/stepAlternatives';

// The creator's reps a family routine hands someone with no targets of their own (`ownTarget: false`,
// shown in the builder as a hint: routineDraft.js) are not that person's target: the player shows
// nothing for them and the review falls back to their own last time, never someone else's reps
// (Duet run, Dec 8: Max was shown, then saved, Nate's 10 reps and earned a PR for them).
//
// A 0 is read the way the review reads it (timedReview.js#reviewRows): 0 reps is no reps, and 0 on an
// exercise that takes a weight is no weight (nobody aims for "0 lb" on a bench). The player showed "0
// lb" for a 0 x 0 bench target that the review then asked numbers for (Duet, Dec 13).
function targetOf(step, exercise) {
  if (!step || step.ownTarget === false) return null;
  const weightless = exercise?.trackingType === 'duration' || isBodyweightLoad(loadTypeOf(exercise));
  const rawWeight = step.targetWeight ?? null;
  const weight = rawWeight != null && (Number(rawWeight) > 0 || weightless) ? rawWeight : null;
  const reps = step.targetReps > 0 ? step.targetReps : null;
  if (weight == null && reps == null) return null;
  return { weight, unit: weight == null ? null : (step.targetUnit ?? null), reps };
}

// `routine` is the starter's copy (the active person's list); `personIds` everyone in the run.
// `routinesOf(personId)` reads that person's Routines list (the query cache, by default).
export function buildPlaySteps(
  routine,
  personIds,
  routinesOf = (id) => queryClient.getQueryData(queryKeys.routines(id)),
  exerciseOf = (id) => (queryClient.getQueryData(queryKeys.exercises()) ?? []).find((e) => String(e.id) === String(id)),
) {
  const copies = {};
  for (const personId of personIds) {
    copies[personId] = (routinesOf(personId) ?? []).find((r) => r.id === routine.id) ?? null;
  }
  const rounds = roundsOf(routine);
  const built = (routine.exercises ?? []).map(writtenStep).map((step, index) => {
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
      for (const other of own?.alternativeTargets ?? []) {
        const exercise = exerciseOf(other.exerciseId);
        const target = targetOf(other, exercise);
        const sets = roundTargets({ ...other, section: step.section }, rounds)?.map((set) => targetOf(set, exercise)) ?? null;
        if (target || sets) (otherTargets[personId] ??= {})[other.exerciseId] = { target, sets };
      }
      const exercise = exerciseOf(step.exerciseId);
      const target = targetOf(own, exercise);
      if (target) targets[personId] = target;
      const sets = own?.ownTarget === false ? null : roundTargets(own, rounds);
      if (sets) byRound[personId] = sets.map((set) => targetOf(set, exercise));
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
      // The step's place in the routine, the same in every round.
      baseIndex: index,
      targets,
      byRound,
      otherTargets,
    };
  });
  // Rounds and sections (the player hand-off): the warm-up once, the workout once per round, the
  // cool-down once, each step played its own time with its own result. A round has its own targets
  // where the person planned them (V176), else the step's.
  const ordered = built
    .map((step, i) => [step, i])
    .sort((a, b) => sectionRank(a[0].section) - sectionRank(b[0].section) || a[1] - b[1])
    .map(([step]) => step);
  const out = [];
  const play = ({ byRound, otherTargets, ...step }, round) => {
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
    out.push({ ...step, targets, ...(others.length > 0 ? { otherTargets: Object.fromEntries(others) } : {}), round });
  };
  for (const step of ordered.filter((s) => sectionRank(s.section) === 0)) play(step, null);
  const main = ordered.filter((s) => s.section === MAIN);
  for (let round = 1; round <= rounds; round += 1) for (const step of main) play(step, round);
  for (const step of ordered.filter((s) => sectionRank(s.section) === 2)) play(step, null);
  return out;
}
