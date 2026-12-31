// A timed routine on the Apple Watch (utils/watchPlan.js). The Watch runs it by the player's own rules
// (utils/timedPlay.js; its copy is ios/App/Shared/TimedRun.swift) from the segments built here, and says
// where it is in a `state` this page can take over, and the other way round. Everything in a state is a
// wall-clock time or a result, so the two need no more than one message for each tap.
import { buildPlaySteps } from '../components/timed/playSteps';
import { circuitTitle, RoundWord } from '../components/timed/playText';
import { countsSetsIn, currentPeople, PLAYING, REVIEW, segmentsOf } from './timedPlay';
import { reviewRows, rowSet } from './timedReview';
import { doingAt } from './stepAlternatives';
import { formatTarget } from './formatSet';
import { shownPlayTarget } from './planTargets';
import { roundsOf } from './timedSteps';
import { resolveExerciseId } from '../lib/exerciseIdMap';

const roundRestOf = (routine) => ({ seconds: routine.roundRestSeconds ?? null, untilReady: routine.roundRestUntilReady === true });

/** One person's steps of a timed routine, as the player would start it. */
export const watchSteps = (routine, personId, exerciseOf, unit) => buildPlaySteps(routine, [personId], () => [routine], exerciseOf, unit);

/** What the Watch needs to run it: the player's segments, and what each step saves. */
export function watchPlay(routine, { personId, unit, exerciseOf }) {
  return playOf({ steps: watchSteps(routine, personId, exerciseOf, unit), rounds: roundsOf(routine), roundRest: roundRestOf(routine) }, { personId, unit, exerciseOf });
}

// Where a step is in its own circuit, in words: the Watch's own count is of one circuit's rounds.
function turnOf(run, { circuit }, round) {
  const sets = countsSetsIn(run, circuit);
  if (!circuit && (!sets || round == null)) return { round };
  const { rounds } = circuit ?? run;
  return { round: null, ...(rounds > 1 ? { turn: `${RoundWord({ sets })} ${round} of ${rounds}` } : {}) };
}

// The rest before a circuit says which one is coming.
function comingUp(steps, { step, before }) {
  const title = before === 'circuit' ? circuitTitle(steps[step + 1].circuit) : '';
  return title ? { circuit: title } : {};
}

// A round the review turned off or on, and a hold whose time it set: the numbers themselves are in the step already.
// Optional, so a Watch app from before them saves as it always did (TimedRun.swift#sets).
function reviewed(edit = {}) {
  return {
    ...(edit.ticked === false ? { off: true } : edit.ticked === true ? { on: true } : {}),
    ...(edit.seconds !== undefined ? { timeSet: true } : {}),
  };
}

function playOf(run, { personId, unit, exerciseOf }) {
  // Each step as the review would save it had it been done: the person's own targets, else not recorded
  // (a plan's reps are shown, never saved).
  // With what their review on this iPhone changed, so Save on the Watch saves what the review shows (Nate,
  // 2026-12-29). Nothing changed: the plan is the one it always was.
  const rows = reviewRows({ steps: run.steps, swaps: run.swaps, results: {}, review: run.review }, personId, { exerciseOf, defaultUnit: unit });
  const edits = run.review?.[personId] ?? {};
  return {
    segments: segmentsOf(run.steps, run.roundRest).map((segment) => ({
      kind: segment.kind, step: segment.step, seconds: segment.seconds, ...comingUp(run.steps, segment),
    })),
    steps: rows.map((row, i) => {
      const set = rowSet({ ...row, ticked: true, saved: false });
      const { target } = doingAt(run, i, personId);
      return {
        stepId: row.stepId,
        exerciseId: resolveExerciseId(row.exerciseId),
        // The routine's own exercise here, where they do another: the finish counts exercises by it, as the
        // player's does (timedReview.js#exercisesIn).
        ...(String(row.writtenId) === String(row.exerciseId) ? {} : { written: resolveExerciseId(row.writtenId) }),
        name: row.exerciseName,
        ...turnOf(run, run.steps[i], row.round),
        target: target ? formatTarget(shownPlayTarget(target)) : null,
        hold: row.timed,
        weight: set.weight,
        unit: set.unit,
        reps: set.reps,
        seconds: set.durationSeconds,
        weightNotRecorded: set.weightNotRecorded === true,
        repsNotRecorded: set.repsNotRecorded === true,
        ...(set.warmup ? { warmup: true } : {}),
        ...reviewed(edits[row.index]),
      };
    }),
  };
}

/** Whether the player's run is this person's alone, so their Watch can carry it on. */
export const isTheirsAlone = (run, personId, runKey) =>
  !!run && currentPeople(run).length === 1 && String(currentPeople(run)[0]) === String(personId) &&
  run.people.some((p) => p.runKey === runKey && String(p.personId) === String(personId));

/** Whether they are in the player's run, whoever else is. */
const isIn = (run, personId, runKey) =>
  !!run && currentPeople(run).some((id) => String(id) === String(personId)) &&
  run.people.some((p) => p.runKey === runKey && String(p.personId) === String(personId));

/**
 * Their part of the player's run for the Watch, or null when they aren't in it. With other people in it, or
 * on a phone following someone else's, the run is moved on from a phone, an iPad or a computer, so the Watch
 * only `follows` it, and says who else is in it.
 */
export function watchTimedFor(run, runKey, { following = false, nameOf = () => null, ...options }) {
  if (!isIn(run, options.personId, runKey)) return null;
  const follows = following || !isTheirsAlone(run, options.personId, runKey);
  const others = currentPeople(run).filter((id) => String(id) !== String(options.personId)).map(nameOf).filter(Boolean);
  return { ...watchTimed(run, options), ...(follows ? { follows: true, with: others } : {}), ...(following ? { joined: true } : {}) };
}

/** The player's run for the Watch: { play, state }. */
export function watchTimed(run, options) {
  const mine = (steps) => Object.fromEntries(
    Object.entries(steps ?? {}).filter(([, people]) => people[options.personId]).map(([step, people]) => {
      const { seconds = null, skipped = false, endedAt = null, clockTimed = false, set } = people[options.personId];
      return [step, { seconds, skipped, endedAt, clockTimed, saved: set != null }];
    }),
  );
  return {
    play: playOf(run, options),
    state: {
      seg: run.seg, segStartedAt: run.segStartedAt, pausedAt: run.pausedAt, extra: run.extra ?? 0, startedAt: run.startedAt,
      pausedMs: run.pausedMs ?? 0, lastActionAt: run.lastActionAt ?? run.startedAt,
      over: run.status !== PLAYING, endedAt: run.endedAt, results: mine(run.results), undone: mine(run.undone),
    },
  };
}

/** A tap on the Watch from before the last one here, heard of late: the Watch was out of reach. */
export const isOlder = (state, run) => state.lastActionAt < (run.lastActionAt ?? run.startedAt);

/** The run where the Watch has it. What the Watch doesn't know (a set logged here meanwhile) is kept. */
export function withWatchState(run, personId, state) {
  const merge = (held, theirs) => Object.fromEntries(
    Object.entries(theirs ?? {}).map(([step, result]) => {
      const { saved: _saved, ...rest } = result;
      const before = held?.[step] ?? {};
      return [step, { ...before, [personId]: { ...rest, set: before[personId]?.set ?? null } }];
    }),
  );
  const { over, results, undone, ...clock } = state;
  return {
    ...run, ...clock, checks: [], pausedAt: clock.pausedAt ?? null, endedAt: clock.endedAt ?? null,
    status: over ? REVIEW : PLAYING, results: merge(run.results, results), undone: merge(run.undone, undone),
  };
}
