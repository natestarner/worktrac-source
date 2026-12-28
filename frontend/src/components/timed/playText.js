// What the player and the playing bar SAY about a moment of the run (phase 4): one wording for both,
// so the bar never names a step differently from the screen it opens.

import { formatRestTime } from '../../utils/datetime';
import { formatTarget } from '../../utils/formatSet';
import { SEGMENT } from '../../utils/timedPlay';

// What is on now: "Get ready", "Rest", or the step's exercise.
export function nowTitle(view) {
  if (!view) return '';
  if (view.kind === SEGMENT.READY) return 'Get ready';
  if (view.kind === SEGMENT.REST) {
    if (view.before === 'circuit') return view.circuit.name ? `Rest before ${view.circuit.name}` : 'Rest';
    return view.roundRest && view.round ? `Rest before ${roundWord(view)} ${view.round}` : 'Rest';
  }
  return view.step?.exerciseName ?? 'Step';
}

// The big clock: what is left of a timed segment (rounded up, so it reads 0:01 until it is over), or,
// on a step that waits for Done, how long it has taken so far.
export function clockText(view) {
  if (!view) return '0:00';
  if (view.waits) return formatRestTime(Math.floor(view.elapsedMs / 1000));
  return formatRestTime(Math.ceil((view.remainingMs ?? 0) / 1000));
}

// Under the clock: "of 5:00"; on a step that waits, what to do to move on (Nate, Dec 10: "a brief
// instruction for the user so they know what to do when they are done"). A phone FOLLOWING someone
// else's run has no Done or Start, so it gets no instruction: "so far", with FollowerControls saying
// whose tap it waits for ("Tap Done below" beside "Waiting for Nate to tap Done"; Duet, Dec 16).
export function clockCaption(view, { following = false } = {}) {
  if (!view) return '';
  if (view.waits && following) return 'so far';
  if (view.waits && view.kind === SEGMENT.REST) return 'Tap Start when you\u2019re ready';
  if (view.waits) {
    if (view.people.length < 2) return 'Tap Done below when you finish';
    return allChecked(view) ? 'Everyone\u2019s done' : 'Tap your check when you finish';
  }
  return `of ${formatRestTime(Math.round(view.totalMs / 1000))}`;
}

// "Round 2 of 3 · Step 2 of 5" (the get-ready counts as the first step's).
export function stepCountText(view) {
  if (!view) return '';
  return metaText(view);
}

// Whether everyone in the run has checked in on the step that waits.
export function allChecked(view) {
  const checked = new Set((view?.checks ?? []).map(String));
  return !!view && view.people.length > 0 && view.people.every((id) => checked.has(String(id)));
}

// One person's own target for a step ("135 lb × 10"), or null.
export function targetText(target, options) {
  if (!target) return null;
  return formatTarget({ targetWeight: target.weight, targetReps: target.reps, targetUnit: target.unit }, options);
}

// The short line the playing bar shows under the step: "0:42 left", "1:05 so far", "Paused".
export function barDetail(view) {
  if (!view) return '';
  if (view.paused) return `Paused · ${clockText(view)}`;
  return view.waits ? `${clockText(view)} so far` : `${clockText(view)} left`;
}

// --- Rounds, sections and the family lanes (the player hand-off) -----------------------------------

// A round is once around a circuit; where one exercise is done again and again it is a set (V206). Of a view, a
// circuit or a review's line: each says it as `sets`.
export const roundWord = (of) => (of?.sets ? 'set' : 'round');
export const RoundWord = (of) => (of?.sets ? 'Set' : 'Round');

// A part's label in the named-parts progress bar: "Warm-up", "Round 2", "Cool-down"; "Workout" for
// the one round beside a warm-up or cool-down; past 3 rounds just the number; none for a lone part.
export function partLabel(part, view) {
  if (!part || view.parts.length < 2) return '';
  if (part.section === 'warmup') return 'Warm-up';
  if (part.section === 'cooldown') return 'Cool-down';
  if (part.circuit?.count > 1) return part.circuit.name ?? 'Exercises';
  if (view.rounds < 2) return 'Workout';
  return view.rounds > 3 ? String(part.round) : `${RoundWord(view)} ${part.round}`;
}

// Where the run is, for the top bar: "Round 2 of 3", "Circuit 1 · Round 2 of 3", "Warm-up", "Cool-down", or
// nothing.
export function placeText(view) {
  if (!view) return '';
  if (view.section === 'warmup') return 'Warm-up';
  if (view.section === 'cooldown') return 'Cool-down';
  return [circuitTitle(view.circuit), roundText(view)].filter(Boolean).join(' · ');
}

// The same in one short line, for the Lock Screen and the bottom bar: a circuit's name only when it plays once.
export function placeShort(view) {
  if (!view?.circuit || view.section !== 'main') return placeText(view);
  return roundText(view) || circuitTitle(view.circuit);
}

// A circuit that goes by its one exercise's name isn't said: the exercise is already the title.
export const circuitTitle = (circuit) => (circuit && !circuit.single ? (circuit.name ?? '') : '');

function roundText(view) {
  return view.rounds > 1 && view.round ? `${RoundWord(view)} ${view.round} of ${view.rounds}` : '';
}

// "Round 2 of 3 · Step 3 of 5" (the step counted within its part, and within the round of a circuit). Where the
// round is a set of one exercise, a step says nothing more.
export function metaText(view) {
  if (!view) return '';
  const place = placeText(view);
  if (view.sets && view.section === 'main') return place;
  // Several circuits are each one part of the bar, all their rounds together (timedPlay.js#partKeyOf).
  const each = view.circuit?.count > 1 ? view.stepsInPart / view.rounds : view.stepsInPart;
  return `${place ? `${place} · ` : ''}Step ${((view.stepInPart - 1) % each) + 1} of ${each}`;
}

// "About 12 min left": what is left, under the progress bar and in its spoken name. A person's words,
// not a countdown ("-1:53 + 9 untimed"; Nate, 2.4 regression): the big clock counts this step. Steps
// with no time of their own aren't in it, so a routine with only those left counts them instead, also while
// getting ready or resting before one (it said "Under 1 min left" there, of a whole routine).
export function leftShortText(view) {
  if (!view) return '';
  const seconds = view.timedLeft > 0 ? Math.ceil(view.routineLeftMs / 1000) : 0;
  if (seconds >= 60) return `About ${Math.round(seconds / 60)} min left`;
  if (seconds > 0) return 'Under 1 min left';
  return view.untimedLeft > 1 ? `${view.untimedLeft} steps left` : 'Last step';
}

// A step's name with its note, for one-line places: "Side plank · Left side". The dot, as in the review:
// a comma ran into a note's own ("Cat-Cow, Slow, with your breath").
export function stepLine(step) {
  if (!step) return '';
  const name = step.exerciseName ?? 'Step';
  const note = (step.note ?? '').trim();
  // The note as typed (Duet loop 5, P1: lowercasing it turned "QA note" into "qA note").
  return note ? `${name} · ${note}` : name;
}

// A step's length for a lane with no target, as m:ss ("0:30", "5:00"): the clock's, the plan's and the
// builder's format. It said "30 sec" under a minute, so one rest screen showed "5:00" and "30 sec"
// side by side (Duet, Dec 11).
export function stepLengthText(step) {
  const s = step?.durationSeconds;
  if (!(s > 0)) return '';
  return formatRestTime(s);
}

// The Next bar's name: the next step, with its part when it starts a new one ("Round 2: Jumping
// jacks", "Cool-down: Child's pose"), or "Finish routine".
export function nextLine(view) {
  const next = view?.nextStep;
  if (!next) return 'Finish routine';
  if (next.circuit) {
    const enters = view.kind === SEGMENT.READY ? view.parts.length > 1 : view.step.circuit?.index !== next.circuit.index;
    if (enters) {
      const title = circuitTitle(next.circuit);
      return title ? `${title}: ${stepLine(next)}` : stepLine(next);
    }
    const again = view.kind !== SEGMENT.READY && view.step.round !== next.round;
    return again && !next.circuit.sets ? `Round ${next.round}: ${stepLine(next)}` : stepLine(next);
  }
  const here = view.parts[view.partIndex]?.key;
  const nextKey = next.section === 'warmup' || next.section === 'cooldown' ? next.section : `round-${next.round ?? 1}`;
  const crosses =
    (view.kind === SEGMENT.STEP && nextKey !== here) || view.roundRest || (view.kind === SEGMENT.READY && view.parts.length > 1);
  if (!crosses) return stepLine(next);
  const part =
    next.section === 'warmup' ? 'Warm-up' : next.section === 'cooldown' ? 'Cool-down' : view.rounds > 1 && !view.sets ? `Round ${next.round ?? 1}` : null;
  return part ? `${part}: ${stepLine(next)}` : stepLine(next);
}

// Whether a run waiting for its review finished: "complete" once it reached its end, "ended" when End
// stopped it early. The review said "complete" either way, even ended before anything was done (Duet,
// Dec 11). `finished` is set only by reaching the end (timedPlay.js#moveOn). The review's header says
// it on the line under the name, since a long name is cut off.
export function reviewState(run) {
  return run?.finished ? 'complete' : 'ended';
}
