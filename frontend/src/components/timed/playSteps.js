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
import { MAIN, needsTime, roundsOf, sectionOf, sectionRank } from '../../utils/timedSteps';

// The creator's reps a family routine hands someone with no targets of their own (`ownTarget: false`,
// shown in the builder as a hint: routineDraft.js) are not that person's target: the player shows
// nothing for them and the review falls back to their own last time, never someone else's reps
// (Duet run, Dec 8: Max was shown, then saved, Nate's 10 reps and earned a PR for them).
function targetOf(step) {
  if (!step || step.ownTarget === false) return null;
  const weight = step.targetWeight ?? null;
  const reps = step.targetReps ?? null;
  if (weight == null && reps == null) return null;
  return { weight, unit: weight == null ? null : (step.targetUnit ?? null), reps };
}

// `routine` is the starter's copy (the active person's list); `personIds` everyone in the run.
// `routinesOf(personId)` reads that person's Routines list (the query cache, by default).
export function buildPlaySteps(
  routine,
  personIds,
  routinesOf = (id) => queryClient.getQueryData(queryKeys.routines(id)),
) {
  const copies = {};
  for (const personId of personIds) {
    copies[personId] = (routinesOf(personId) ?? []).find((r) => r.id === routine.id) ?? null;
  }
  const built = (routine.exercises ?? []).map((step, index) => {
    const targets = {};
    for (const personId of personIds) {
      const copy = copies[personId];
      // Matched by the step's stable id; by position only for a list from before step ids.
      const own =
        copy?.exercises?.find((s) => s.id != null && s.id === step.id) ??
        (step.id == null ? copy?.exercises?.[index] : null);
      const target = targetOf(own);
      if (target) targets[personId] = target;
    }
    return {
      stepId: step.id ?? null,
      exerciseId: step.exerciseId,
      exerciseName: step.exerciseName ?? null,
      stepMode: step.stepMode ?? null,
      // A Countdown with no time runs as Until done; the start warned about it.
      durationSeconds: needsTime(step) ? null : (step.durationSeconds ?? null),
      restAfterSeconds: step.restAfterSeconds ?? null,
      note: step.note ?? null,
      section: sectionOf(step),
      // The step's place in the routine, the same in every round.
      baseIndex: index,
      targets,
    };
  });
  // Rounds and sections (the player hand-off): the warm-up once, the workout once per round, the
  // cool-down once, each step played its own time with its own result. Every round uses the step's
  // targets (a different target each round was left out, Nate, Dec 10).
  const ordered = built
    .map((step, i) => [step, i])
    .sort((a, b) => sectionRank(a[0].section) - sectionRank(b[0].section) || a[1] - b[1])
    .map(([step]) => step);
  const rounds = roundsOf(routine);
  const out = [];
  for (const step of ordered.filter((s) => sectionRank(s.section) === 0)) out.push({ ...step, round: null });
  const main = ordered.filter((s) => s.section === MAIN);
  for (let round = 1; round <= rounds; round += 1) for (const step of main) out.push({ ...step, round });
  for (const step of ordered.filter((s) => sectionRank(s.section) === 2)) out.push({ ...step, round: null });
  return out;
}
