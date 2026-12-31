// The timed routine player's run (phase 4 of the timed and family routines plan): what is playing,
// where it is, and what happened at each step, as PURE functions of the run and the time. The
// provider (context/TimedPlayContext.jsx) holds one run, persists it, and calls these; the player,
// the playing bar and the step alerts only ever read `viewOf`.
//
// ## Wall-clock, never counted
//
// Nothing here counts seconds. The run records WHEN its current segment started (`segStartedAt`, an
// epoch ms) and, while paused, when the pause began. Everything on screen is computed from those and
// `now`, so a phone that was locked for ten minutes, an app iOS killed and relaunched, or a reload
// after a deploy is right the moment it is looked at again: `catchUp` walks forward through every
// Countdown and rest that ran out meanwhile, each one ending at the time it actually ran out. This is
// how the rest timer and the hold timer already work (UIContext, AppStateContext's holdStartedAt).
//
// ## Segments
//
// A run is a list of segments built once from the routine's steps at Start (`segmentsOf`): a 10-second
// get-ready, then each step, each followed by its rest when it has one (never after the last step;
// timedSteps.js#restAfter). A Countdown step with a time counts down and moves on by itself; an Until
// done step -- and a Countdown with no time, which starting anyway runs as Until done (phase 3) --
// counts up and waits for Done.
//
// ## Results, per step and person
//
// The player logs nothing (decided Dec 4). It keeps, for each step and each person present, what
// happened: the time taken and whether it was skipped. The review (phase 5) turns those into sets.
// Logging inside the player later fills a result's `set` early and saves it through that same path.
//
// A family run has ONE clock, so everyone present at a step shares its time. Who was present is each
// person's `from`/`to` segment: someone added mid-run is there from the segment they joined at (the
// step on screen included); someone removed is gone from the segment they left at (the step on screen
// included), so their review covers only the steps they were there for.

import { shownStep, swapFrom } from './stepAlternatives';
import { COUNTDOWN, MAIN, needsTime, restAfter, sectionOf } from './timedSteps';

export const PLAY_VERSION = 1;

// The get-ready before the first step (the plan's "10-second get-ready").
export const GET_READY_SECONDS = 10;

// Back within this much of a step's start goes to the step before; later, it restarts the step. The
// music-player convention, so a double tap of Back walks back two steps.
export const BACK_RESTART_MS = 3000;

// A step left by End, or an Until done step left by Skip, before this much of it was done counts as
// skipped -- unticked in the review. After it, as done for the time it actually ran ("a step stopped
// at 4:10 isn't logged as 6:00"). Five seconds is long enough that a tap on the wrong button is not a
// set, and short enough that any real attempt at a step is kept. Skip on a COUNTDOWN is always a skip
// (Nate, Dec 13, from Duet's Dec 11 pass: six seconds of bench came in as the 135 x 10 target and
// made false bests), so the floor never applies there.
export const SKIP_FLOOR_MS = 5000;

// A Countdown step this long or longer gets a halfway cue.
export const HALFWAY_MIN_SECONDS = 60;

// Paused, or waiting on an Until done step, with nothing tapped for this long ends the run by itself
// ("Forgot to end it"), at the moment it went idle, and the review waits behind the Log tab banner.
export const IDLE_END_MS = 60 * 60 * 1000;

// How much +30s adds.
export const ADD_TIME_SECONDS = 30;

const READY = 'ready';
const STEP = 'step';
const REST = 'rest';

export const PLAYING = 'playing';
export const REVIEW = 'review';

// The segments of a routine's steps. A step's `seconds` is null when it waits for a tap.
//
// Rounds and sections (the player hand-off): the steps are already expanded (playSteps.js): warm-up
// once, the workout once per round (each step carries its `round`), cool-down once. Between two
// rounds the only rest is the routine's rest between rounds (`roundRest`: seconds, or until ready, a
// rest that waits for Start); the round's last step has no rest of its own, as in the builder. No rest
// is added between sections ("only rest when a user enters rest").
export function segmentsOf(steps, roundRest = null) {
  const list = steps ?? [];
  const segments = [{ kind: READY, step: 0, seconds: GET_READY_SECONDS }];
  list.forEach((step, index) => {
    const timed = step.stepMode === COUNTDOWN && !needsTime(step) && step.durationSeconds > 0;
    segments.push({ kind: STEP, step: index, seconds: timed ? step.durationSeconds : null });
    const next = list[index + 1];
    // In a circuit each step carries the rest that follows it (playSteps.js#turnsOf).
    if (step.circuit) {
      const { seconds, before } = step.rest ?? {};
      if (next && step.rest) segments.push({ kind: REST, step: index, seconds, ...(before === 'step' ? {} : { roundRest: true, before }) });
      return;
    }
    if (next && sectionOf(step) === MAIN && sectionOf(next) === MAIN && (next.round ?? 1) !== (step.round ?? 1)) {
      if (roundRest?.untilReady) segments.push({ kind: REST, step: index, seconds: null, roundRest: true });
      else if (roundRest?.seconds > 0) segments.push({ kind: REST, step: index, seconds: roundRest.seconds, roundRest: true });
      return;
    }
    const rest = restAfter(step, index, list.length, next);
    if (rest > 0) segments.push({ kind: REST, step: index, seconds: rest });
  });
  return segments;
}

// The part of the routine a step belongs to: the warm-up, a round of the workout, or the cool-down. Of several
// circuits each is one part: a bar per round of them all would be too thin to read.
export function partKeyOf(step) {
  const section = sectionOf(step);
  if (step?.circuit && (step.circuit.count > 1 || step.circuit.sets)) return `circuit-${step.circuit.index}`;
  return section === MAIN ? `round-${step?.round ?? 1}` : section;
}

// The part a segment draws in: a step's and its rest's own; the get-ready's is the first step's, and a
// rest between rounds belongs to the round it leads into.
function segmentPart(segment, steps) {
  const index = segment.kind === READY ? 0 : segment.roundRest ? segment.step + 1 : segment.step;
  return partKeyOf(steps[index]);
}

// Whether going around is one exercise done again: its circuit says so, and in a run without circuits (which a phone
// that isn't updated can still follow, so its steps don't say it) the workout has a single exercise.
export function countsSetsIn(run, circuit) {
  if (circuit) return circuit.sets === true;
  if (!(run.rounds > 1)) return false;
  return new Set(run.steps.filter((s) => !s.circuit && sectionOf(s) === MAIN).map((s) => s.baseIndex ?? s.exerciseId)).size === 1;
}

// The routine's parts in order -- [{ key, section, round, segments: [segment index], steps }] -- for
// the named-parts progress bar.
export function partsOf(run) {
  const segments = segmentList(run);
  const parts = [];
  segments.forEach((segment, i) => {
    const key = segmentPart(segment, run.steps);
    let part = parts[parts.length - 1];
    if (!part || part.key !== key) {
      const step = run.steps[segment.kind === READY ? 0 : segment.roundRest ? segment.step + 1 : segment.step];
      const section = sectionOf(step);
      part = { key, section, circuit: step?.circuit ?? null, round: section === MAIN ? (step?.round ?? 1) : null, segments: [], steps: 0 };
      parts.push(part);
    }
    part.segments.push(i);
    if (segment.kind === STEP) part.steps += 1;
  });
  return parts;
}

// A new run, starting now with the get-ready. `steps` is the routine's steps as they are at Start,
// each with every person's targets (`targets: { [personId]: { weight, unit, reps } }`): the player
// keeps running the version it started with when the routine is edited mid-run. `people` is
// [{ personId, runKey, groupKey, freshWorkout }]: each person's own run (AppStateContext names them).
export function createRun({ key, routineId, routineName, steps, people, now, rounds = 1, roundRest = null }) {
  return {
    v: PLAY_VERSION,
    key,
    routineId,
    routineName: routineName ?? null,
    startedAt: now,
    steps: steps ?? [],
    // The routine's rounds and its rest between them (seconds, or untilReady): the steps are expanded.
    rounds: rounds > 1 ? rounds : 1,
    roundRest: roundRest && (roundRest.untilReady || roundRest.seconds > 0) ? roundRest : null,
    // Who has checked in on the Until done step on screen (a check only marks done; it saves nothing).
    checks: [],
    // Time spent paused, so "time so far" is the time worked.
    pausedMs: 0,
    people: (people ?? []).map((p) => ({ ...p, from: 0, to: null })),
    seg: 0,
    segStartedAt: now,
    pausedAt: null,
    extra: 0,
    results: {},
    status: PLAYING,
    endedAt: null,
    lastActionAt: now,
  };
}

function segmentList(run) {
  return segmentsOf(run.steps, run.roundRest);
}

function present(person, segIndex) {
  if (person.from > segIndex || (person.to != null && segIndex >= person.to)) return false;
  // Out between a Drop out and a Bring in (`gaps`, [out, back) segment ranges): the steps before stay.
  return !(person.gaps ?? []).some(([a, b]) => segIndex >= a && segIndex < b);
}

// Who is in the run at a segment (everyone present there), as person ids.
export function presentAt(run, segIndex) {
  return run.people.filter((p) => present(p, segIndex)).map((p) => p.personId);
}

// Who is in the run now: everyone not removed, and not following it on their own phone (phase 6,
// `away`). Someone away is still PRESENT (presentAt), so every step is still recorded for them and the
// run's step log stays whole however many have moved to their own phones; they are only off this
// phone's lanes, checks and review, because their own phone does all of that for them.
export function currentPeople(run) {
  return run.people.filter((p) => p.to == null && !p.away).map((p) => p.personId);
}

function elapsedMs(run, now) {
  const at = run.pausedAt ?? now;
  return Math.max(0, at - run.segStartedAt);
}

function totalMs(segment, run) {
  return segment.seconds == null ? null : (segment.seconds + (run.extra ?? 0)) * 1000;
}

// Records what happened at the step segment being left, for everyone present at it.
//
// A step Back reopened (`undone`, below) that is left again as a skip keeps what it had before: the
// person already did it, and going back to it then moving on (or leaving, or ending) before the redo
// was under way is not "didn't do it" (Duet, Dec 17: Max had done Air Squat, Nate tapped Back to it,
// Max left, and Air Squat came into Max's review skipped). Nor is it for someone who checked it and then
// dropped out (removePerson), whatever the others do with it.
function recordStep(run, segIndex, segment, { seconds, skipped: skippedByAll, endedAt, clockTimed }) {
  if (segment.kind !== STEP) return run.results;
  const forStep = { ...(run.results[segment.step] ?? {}) };
  for (const personId of presentAt(run, segIndex)) {
    const skipped = skippedByAll && !leftHavingDone(run, personId, segIndex);
    // A set saved from the Log page stays with its step through a Back (undone keeps it too), so the
    // review never saves it twice.
    const set = forStep[personId]?.set ?? run.undone?.[segment.step]?.[personId]?.set ?? null;
    const earlier = skipped ? doneBefore(run, segment.step, personId) : null;
    forStep[personId] = earlier
      ? { ...earlier, set: set ?? earlier.set ?? null }
      : {
          seconds: skipped ? null : Math.max(1, Math.round(seconds)),
          skipped,
          endedAt,
          // A Countdown's time is set by the clock, so it never counts toward Longest time (phase 5).
          clockTimed,
          // A set logged on the Log page during the run for this step and person (timedReview.js#markStepSaved).
          set,
        };
  }
  return { ...run.results, [segment.step]: forStep };
}

function hasChecked(run, personId) {
  return (run.checks ?? []).some((id) => String(id) === String(personId));
}

function leftHavingDone(run, personId, segIndex) {
  return hasChecked(run, personId) && run.people.some((p) => String(p.personId) === String(personId) && p.to === segIndex + 1);
}

// What a person did at a step before Back reopened it, when that was more than a skip.
function doneBefore(run, step, personId) {
  const earlier = run.undone?.[step]?.[personId];
  return earlier && !earlier.skipped ? earlier : null;
}

// `undone` without the step on screen: leaving it settles it (recordStep above), done again or not.
function settledUndone(run) {
  const segment = segmentList(run)[run.seg];
  if (!run.undone || segment?.kind !== STEP || !(segment.step in run.undone)) return run.undone;
  const { [segment.step]: _settled, ...rest } = run.undone;
  return rest;
}

// Moves to the segment after the current one, which starts at `startAt`; past the last, the run is
// over and waits for its review.
function moveOn(run, startAt, results) {
  const segments = segmentList(run);
  const next = run.seg + 1;
  const undone = settledUndone(run);
  if (next >= segments.length) {
    // `finished`: it ran to its end (not End), so the player shows the finish before the review.
    return { ...run, results, undone, status: REVIEW, endedAt: startAt, pausedAt: null, extra: 0, checks: [], finished: true };
  }
  return {
    ...run,
    results,
    undone,
    checks: [],
    seg: next,
    segStartedAt: startAt,
    // A segment entered while paused starts paused, at the start.
    pausedAt: run.pausedAt == null ? null : startAt,
    extra: 0,
  };
}

// Walks forward through every timed segment that ran out by `now`, each ending at the moment it ran
// out. Returns the same run when nothing changed, so a ticker can call it every frame.
export function catchUp(run, now) {
  if (!run || run.status !== PLAYING || run.pausedAt != null) return run;
  let current = run;
  const segments = segmentList(run);
  // Bounded by the segment count: every pass either moves on or stops.
  for (let guard = 0; guard <= segments.length; guard += 1) {
    if (current.status !== PLAYING) return current;
    const segment = segments[current.seg];
    const total = totalMs(segment, current);
    if (total == null || now - current.segStartedAt < total) return current;
    const endAt = current.segStartedAt + total;
    const results = recordStep(current, current.seg, segment, {
      seconds: total / 1000,
      skipped: false,
      endedAt: endAt,
      clockTimed: true,
    });
    current = moveOn(current, endAt, results);
  }
  return current;
}

function touched(run, now) {
  return { ...run, lastActionAt: now };
}

// Leaves the current segment early (Skip, Done, End). A step done for at least SKIP_FLOOR_MS keeps the
// time it ran; less is a skip, and so is a Countdown left by Skip (`skipped`). A Countdown's time stays
// the clock's.
function leaveCurrent(run, now, { done = false, skipped: skippedOutright = false } = {}) {
  const segments = segmentList(run);
  const segment = segments[run.seg];
  const ran = elapsedMs(run, now);
  const skipped = skippedOutright || (!done && ran < SKIP_FLOOR_MS);
  return recordStep(run, run.seg, segment, {
    seconds: ran / 1000,
    skipped,
    endedAt: now,
    clockTimed: segment.seconds != null,
  });
}

export function pause(run, now) {
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING || caught.pausedAt != null) return caught;
  return touched({ ...caught, pausedAt: now }, now);
}

export function resume(run, now) {
  if (run.status !== PLAYING || run.pausedAt == null) return run;
  const paused = now - run.pausedAt;
  return touched(
    { ...run, segStartedAt: run.segStartedAt + paused, pausedAt: null, pausedMs: (run.pausedMs ?? 0) + paused },
    now,
  );
}

// Skip. On a Countdown it means "we didn't do this": the step comes into the review skipped however
// long it ran, and the run goes straight to the NEXT STEP, past the rests between (the Next bar reads
// "Skip to Run", so that is where it lands; Nate, Dec 13). On an Until done step there is no clock to
// skip, so it moves on like Done once the step is under way (SKIP_FLOOR_MS): someone who finished and
// tapped Skip did the step. Getting ready or resting, it starts what comes next now.
export function skip(run, now) {
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING) return caught;
  const segments = segmentList(caught);
  const segment = segments[caught.seg];
  const countdown = segment.kind === STEP && segment.seconds != null;
  const results = leaveCurrent(caught, now, { skipped: countdown });
  let moved = moveOn(caught, now, results);
  if (countdown) {
    while (moved.status === PLAYING && segments[moved.seg].kind === REST) moved = moveOn(moved, now, moved.results);
  }
  return touched(moved, now);
}

// Done on an Until done step: the time it took counts, however short.
export function done(run, now) {
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING) return caught;
  const segment = segmentList(caught)[caught.seg];
  if (segment.kind !== STEP) return caught;
  const results = leaveCurrent(caught, now, { done: true });
  return touched(moveOn(caught, now, results), now);
}

// Back: restarts the segment once it is BACK_RESTART_MS in; before that, goes to the step before (its
// result is taken off, since it is being done again). From the first step, it restarts that step.
// What was taken off is kept aside (`undone`, by step and person) until the step is left again: done
// again, the new result replaces it; left as a skip, it comes back (recordStep).
export function back(run, now) {
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING) return caught;
  const segments = segmentList(caught);
  const restart = (seg) => {
    const results = { ...caught.results };
    let undone = caught.undone;
    if (segments[seg].kind === STEP) {
      const step = segments[seg].step;
      if (results[step]) undone = { ...(undone ?? {}), [step]: { ...(undone?.[step] ?? {}), ...results[step] } };
      delete results[step];
    }
    return {
      ...caught,
      results,
      undone,
      checks: [],
      seg,
      segStartedAt: now,
      pausedAt: caught.pausedAt == null ? null : now,
      extra: 0,
    };
  };
  if (elapsedMs(caught, now) >= BACK_RESTART_MS || caught.seg === 0) return touched(restart(caught.seg), now);
  let target = caught.seg - 1;
  while (target > 0 && segments[target].kind !== STEP) target -= 1;
  if (target <= 0) return touched(restart(caught.seg), now);
  return touched(restart(target), now);
}

// A check on an Until done step: marks one person done for the group, or undoes it. It saves nothing
// (the review saves the sets) and moves nothing on: the Next bar does, once everyone is in.
export function toggleCheck(run, personId, now) {
  const caught = catchUp(run, now);
  if (!waitsOnStep(caught)) return caught;
  const checks = caught.checks ?? [];
  const has = hasChecked(caught, personId);
  return touched({ ...caught, checks: has ? checks.filter((id) => String(id) !== String(personId)) : [...checks, personId] }, now);
}

// All done: everyone in the run checked in at once (one person checking the room in).
export function checkAll(run, now) {
  const caught = catchUp(run, now);
  if (!waitsOnStep(caught)) return caught;
  const left = (caught.checks ?? []).filter((id) => leftHavingDone(caught, id, caught.seg));
  return touched({ ...caught, checks: [...currentPeople(caught), ...left] }, now);
}

function waitsOnStep(run) {
  if (!run || run.status !== PLAYING) return false;
  const segment = segmentList(run)[run.seg];
  return segment.kind === STEP && segment.seconds == null;
}

// +30 seconds on a Countdown or a rest (an Until done step has no end to move).
export function addTime(run, now, seconds = ADD_TIME_SECONDS) {
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING) return caught;
  const segment = segmentList(caught)[caught.seg];
  if (segment.seconds == null) return caught;
  return touched({ ...caught, extra: (caught.extra ?? 0) + seconds }, now);
}

// End: the step on screen is kept if it was really under way (as Skip keeps it), and every step not
// reached has no result, which the review shows unticked.
export function end(run, now) {
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING) return caught;
  const results = leaveCurrent(caught, now);
  // Paused when End was confirmed (the player pauses while it asks): that wait is paused time too.
  const pausedMs = (caught.pausedMs ?? 0) + (caught.pausedAt != null ? now - caught.pausedAt : 0);
  return { ...caught, results, status: REVIEW, endedAt: now, pausedAt: null, pausedMs, extra: 0, lastActionAt: now };
}

// When the run went idle, or null while it is not: paused, or waiting on an Until done step, measured
// from the later of that and the last tap.
export function idleSince(run) {
  if (!run || run.status !== PLAYING) return null;
  const segment = segmentList(run)[run.seg];
  let since = null;
  if (run.pausedAt != null) since = run.pausedAt;
  else if (segment.seconds == null) since = run.segStartedAt;
  if (since == null) return null;
  return Math.max(since, run.lastActionAt ?? since);
}

// "Forgot to end it": a run idle for IDLE_END_MS ends at the moment it went idle. The step it was
// waiting on is left unticked: nobody tapped Done, so how long it took is not known.
export function endIfIdle(run, now) {
  const caught = catchUp(run, now);
  const since = idleSince(caught);
  if (since == null || now - since < IDLE_END_MS) return caught;
  // ...unless Back had reopened it after it was done: then it keeps what it had (recordStep).
  const segment = segmentList(caught)[caught.seg];
  let results = caught.results;
  if (segment.kind === STEP && caught.undone?.[segment.step]) {
    const forStep = { ...(results[segment.step] ?? {}) };
    for (const personId of presentAt(caught, caught.seg)) {
      const earlier = doneBefore(caught, segment.step, personId);
      if (earlier && !forStep[personId]) forStep[personId] = earlier;
    }
    results = { ...results, [segment.step]: forStep };
  }
  return { ...caught, results, status: REVIEW, endedAt: since, pausedAt: null, extra: 0 };
}

// Someone joins mid-run: they are there from the segment on screen (and so for the step on screen).
// Someone who was removed and comes back is there again from now, and keeps the steps they did before
// dropping out (Duet, Dec 17: coming back reset `from`, which would have dropped them from the review).
export function addPerson(run, person, now) {
  const existing = run.people.find((p) => String(p.personId) === String(person.personId));
  if (existing && existing.to == null) return run;
  const gap = existing && existing.to < run.seg ? [[existing.to, run.seg]] : [];
  const entry = existing
    ? { ...existing, to: null, gaps: [...(existing.gaps ?? []), ...gap] }
    : { ...person, from: run.seg, to: null };
  // Back in their own place, so nobody's tile moves.
  const people = existing ? run.people.map((p) => (p === existing ? entry : p)) : [...run.people, entry];
  return touched({ ...run, people }, now);
}

// One person does another exercise from this step on (utils/stepAlternatives.js). `index` is the step the
// sheet was opened for, which the clock may have moved on from since: it is still the one they meant.
export function swap(run, personId, index, instead, now) {
  const caught = catchUp(run, now);
  if (!caught?.steps[index]) return caught;
  return touched(swapFrom(caught, personId, index, instead), now);
}

// The steps of a run with one more person's targets and choices on them, for someone who joins after it
// started: `theirs` is buildPlaySteps for them alone.
export function withPersonSteps(run, personId, theirs) {
  const own = new Map((theirs ?? []).map((step) => [`${step.stepId}-${step.round}`, step]));
  const steps = run.steps.map((step) => {
    const mine = step.stepId == null ? null : own.get(`${step.stepId}-${step.round}`);
    if (!mine) return step;
    const next = { ...step };
    for (const field of ['targets', 'chosen', 'otherTargets']) {
      if (mine[field]?.[personId] != null) next[field] = { ...step[field], [personId]: mine[field][personId] };
    }
    return next;
  });
  return { ...run, steps };
}

// Someone drops out: gone from the segment on screen, or from the next one when they had checked this one, which they
// then did (Duet, 2026-12-31, F03: it was saved as skipped, so not at all). Their check stays, for recordStep and for
// when they come back. The last person can't be removed -- End ends a run nobody is doing.
export function removePerson(run, personId, now) {
  const stillIn = currentPeople(run);
  if (stillIn.length <= 1 || !stillIn.some((id) => String(id) === String(personId))) return run;
  const out = waitsOnStep(run) && hasChecked(run, personId) ? run.seg + 1 : run.seg;
  const people = run.people.map((p) =>
    String(p.personId) === String(personId) ? { ...p, to: Math.max(p.from, out) } : p,
  );
  return touched({ ...run, people }, now);
}

// Each step's result for one person, in order, over the steps they were there for:
// [{ index, step, result }] where result is null for a step reached but not left (never: the run is
// over by the review) or not reached at all.
export function resultsFor(run, personId) {
  const person = run.people.find((p) => String(p.personId) === String(personId));
  if (!person) return [];
  const segments = segmentList(run);
  const rows = [];
  segments.forEach((segment, segIndex) => {
    if (segment.kind !== STEP || !present(person, segIndex)) return;
    rows.push({ index: segment.step, step: run.steps[segment.step], result: run.results[segment.step]?.[personId] ?? null });
  });
  return rows;
}

// How much of one exercise of the routine is really done: { done, of }, a round each (`of` is 1 for a
// warm-up, a cool-down or a single round). A round counts once anyone did it, as the finish's Exercises
// do; one that was skipped never does, and one Back reopened doesn't until it is left again.
export function roundsDone(run, baseIndex) {
  const rounds = run.steps.flatMap((step, index) => ((step.baseIndex ?? index) === baseIndex ? [index] : []));
  const did = (index) => Object.values(run.results?.[index] ?? {}).some((r) => r && r.skipped === false);
  return { done: rounds.filter(did).length, of: rounds.length };
}

// Whether a run that is over has nothing in it to save or show: no step anyone did, and none logged
// from the Log page along the way (`set`).
export function nothingDone(run) {
  return Object.values(run.results ?? {}).every((byPerson) =>
    Object.values(byPerson ?? {}).every((r) => !r || (r.skipped !== false && !r.set)),
  );
}

// Whether a step was left with nobody having done it.
export function wasSkipped(run, index) {
  const results = Object.values(run.results?.[index] ?? {});
  return results.length > 0 && results.every((r) => r?.skipped !== false);
}

// Everything the screen shows, at `now`. `remainingMs` and `progress` are null on a step that waits
// for a tap; `routineLeftMs` is every Countdown and rest still to come plus what is left of this one,
// and `untimedLeft` and `timedLeft` how many steps from here (this one included) have no time, or some.
export function viewOf(run, now) {
  if (!run) return null;
  const segments = segmentList(run);
  const segment = segments[Math.min(run.seg, segments.length - 1)];
  const elapsed = elapsedMs(run, now);
  const total = totalMs(segment, run);
  const remaining = total == null ? null : Math.max(0, total - elapsed);
  let routineLeftMs = remaining ?? 0;
  let untimedLeft = segment.kind === STEP && segment.seconds == null ? 1 : 0;
  let timedLeft = segment.kind === STEP && segment.seconds != null ? 1 : 0;
  for (let i = run.seg + 1; i < segments.length; i += 1) {
    if (segments[i].seconds != null) routineLeftMs += segments[i].seconds * 1000;
    if (segments[i].kind !== STEP) continue;
    if (segments[i].seconds == null) untimedLeft += 1;
    else timedLeft += 1;
  }
  // The part on screen, its step count, and how full each part is: steps done plus the share of the
  // one under way (a step that waits fills when it is finished).
  const progress = total == null ? null : Math.min(1, total === 0 ? 1 : elapsed / total);
  const over = run.status !== PLAYING;
  const parts = partsOf(run).map((part) => {
    const done = part.segments.reduce(
      (sum, i) => sum + (over || i < run.seg ? 1 : i === run.seg ? (progress ?? 0) : 0),
      0,
    );
    return { key: part.key, section: part.section, circuit: part.circuit, round: part.round, steps: part.steps, segmentCount: part.segments.length, fill: done / part.segments.length, has: part.segments.includes(run.seg) };
  });
  const partIndex = Math.max(0, parts.findIndex((p) => p.has));
  const part = parts[partIndex];
  const focusIndex = segment.kind === STEP ? segment.step : segment.kind === READY ? 0 : segment.step + 1;
  const focus = run.steps[Math.min(focusIndex, run.steps.length - 1)];
  const circuit = focus?.circuit ?? null;
  const partKey = part?.key;
  let stepInPart = 0;
  for (let i = 0; i <= Math.min(focusIndex, run.steps.length - 1); i += 1) {
    if (partKeyOf(run.steps[i]) === partKey) stepInPart += 1;
  }
  // What comes after this one, as a STEP: the get-ready's is the first step; a step's or a rest's is
  // the next step.
  const nextStepIndex = segment.kind === READY ? 0 : segment.step + 1;
  const people = currentPeople(run);
  return {
    status: run.status,
    kind: segment.kind,
    segIndex: run.seg,
    segmentCount: segments.length,
    stepIndex: segment.step,
    step: shownStep(run, segment.step, people),
    stepCount: run.steps.length,
    nextStep: shownStep(run, nextStepIndex, people),
    nextStepIndex,
    waits: total == null,
    elapsedMs: elapsed,
    totalMs: total,
    remainingMs: remaining,
    progress,
    routineLeftMs,
    untimedLeft,
    timedLeft,
    paused: run.pausedAt != null,
    people,
    // Rounds and sections (the player hand-off).
    rounds: circuit?.rounds ?? run.rounds ?? 1,
    roundRest: !!segment.roundRest,
    section: part?.section ?? MAIN,
    round: circuit ? focus.round : (part?.round ?? null),
    // The circuit of a routine that has them, and what a rest in it leads to: 'round' or 'circuit'.
    circuit,
    sets: countsSetsIn(run, circuit),
    before: segment.before ?? null,
    parts,
    partIndex,
    stepInPart: Math.max(1, stepInPart),
    stepsInPart: part?.steps ?? run.steps.length,
    // Someone who ticked and then dropped out is not one of those still in it ("3 of 2 done").
    checks: segment.kind === STEP && total == null ? (run.checks ?? []).filter((id) => people.some((p) => String(p) === String(id))) : [],
    // Time worked so far: since the start, less any pause.
    workedMs: Math.max(0, (run.endedAt ?? run.pausedAt ?? now) - run.startedAt - (run.pausedMs ?? 0)),
  };
}

// The cue a tick should play going from `before` to `after` (two views a moment apart), or null:
//   'go'   -- a new segment started (a higher beep and a haptic)
//   'tick' -- 3, 2 or 1 seconds left of a timed segment
//   'half' -- halfway through a Countdown step of HALFWAY_MIN_SECONDS or more
// Only between two views close in time: catching up after the phone was locked must not fire a burst
// of stale beeps (the step alerts already said it). The caller passes `gapMs`.
export const CUE_MAX_GAP_MS = 1500;

export function cueBetween(before, after, gapMs) {
  if (!before || !after || gapMs > CUE_MAX_GAP_MS || after.status !== PLAYING || after.paused) return null;
  if (after.segIndex !== before.segIndex) return 'go';
  if (after.remainingMs == null || before.remainingMs == null) return null;
  const secondsBefore = Math.ceil(before.remainingMs / 1000);
  const secondsAfter = Math.ceil(after.remainingMs / 1000);
  if (secondsAfter !== secondsBefore && secondsAfter >= 1 && secondsAfter <= 3) return 'tick';
  if (after.kind === STEP && after.totalMs >= HALFWAY_MIN_SECONDS * 1000) {
    const half = after.totalMs / 2;
    if (before.elapsedMs < half && after.elapsedMs >= half) return 'half';
  }
  return null;
}

// "Next: Lunge" comes this long before the end of a Countdown that no rest follows, if it is long enough for a
// warning to be one.
export const WARN_BEFORE_MS = 10_000;
const WARN_MIN_SECONDS = 30;

export function warnsBeforeNext(run) {
  const segments = segmentList(run);
  const segment = segments[run.seg];
  return segment?.kind === STEP && segment.seconds >= WARN_MIN_SECONDS && segments[run.seg + 1]?.kind === STEP;
}

/** Whether the time for that warning passed between two views a moment apart, as cueBetween asks. */
export function warningBetween(run, before, after, gapMs) {
  if (!before || gapMs > CUE_MAX_GAP_MS || after.status !== PLAYING || after.paused) return false;
  if (after.segIndex !== before.segIndex || after.remainingMs == null) return false;
  return before.remainingMs > WARN_BEFORE_MS && after.remainingMs <= WARN_BEFORE_MS && warnsBeforeNext(run);
}

// The step alerts to schedule on the device, from now: one per segment change still to come, until a
// step that waits for a tap (nobody knows when Done will be tapped) or the end. Nothing while paused
// or over. [{ at: epoch ms, title, body }], with `say` where `sayOf(before, after)` has words for that
// change (`after` null at the end). iOS keeps up to 64 pending; the caller caps it.
export function stepAlertsFrom(run, now, nameOf = () => null, sayOf = () => null) {
  if (!run || run.status !== PLAYING || run.pausedAt != null) return [];
  const caught = catchUp(run, now);
  if (caught.status !== PLAYING) return [];
  const segments = segmentList(caught);
  const alerts = [];
  const add = (alert, i) => {
    const seen = (seg) => (segments[seg] ? viewOf({ ...caught, seg }, 0) : null);
    const say = sayOf(seen(i), seen(i + 1));
    alerts.push(say ? { ...alert, say } : alert);
  };
  let at = caught.segStartedAt;
  let extra = caught.extra ?? 0;
  for (let i = caught.seg; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment.seconds == null) break;
    at += (segment.seconds + extra) * 1000;
    extra = 0;
    const next = segments[i + 1];
    if (!next) {
      add({ at, title: `${caught.routineName ?? 'Routine'} complete`, body: 'Open Huddle to save it.' }, i);
      break;
    }
    if (next.kind === REST) {
      const title = next.seconds == null ? `Ready for the next ${nextUp(caught, next)}?` : `Rest ${formatClock(next.seconds)}`;
      add({ at, title, body: upNextBody(caught, next.step + 1, nameOf) }, i);
    } else {
      const step = shownStep(caught, next.step, currentPeople(caught));
      const name = nameOf(step?.exerciseId) ?? step?.exerciseName ?? 'Next step';
      add({ at, title: name, body: next.seconds == null ? 'Tap Done when you finish.' : formatClock(next.seconds) }, i);
    }
  }
  return alerts.filter((alert) => alert.at > now);
}

function nextUp(run, segment) {
  if (segment.before === 'circuit') return 'circuit';
  return countsSetsIn(run, run.steps[segment.step].circuit) ? 'set' : 'round';
}

function upNextBody(run, stepIndex, nameOf) {
  const step = shownStep(run, stepIndex, currentPeople(run));
  if (!step) return 'Last rest.';
  const name = nameOf(step.exerciseId) ?? step.exerciseName;
  return name ? `Up next: ${name}` : 'Up next.';
}

// m:ss, for alerts (the screen uses datetime.js#formatRestTime, which this mirrors).
export function formatClock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// A persisted run from an unknown shape (a newer build's, or a damaged one) reads as none, never as a
// half-understood run: one that can't be played or reviewed would be worse than none.
export function isUsableRun(run) {
  return (
    !!run &&
    run.v === PLAY_VERSION &&
    Array.isArray(run.steps) &&
    Array.isArray(run.people) &&
    run.people.length > 0 &&
    typeof run.seg === 'number' &&
    typeof run.segStartedAt === 'number' &&
    (run.status === PLAYING || run.status === REVIEW)
  );
}

export const SEGMENT = { READY, STEP, REST };
