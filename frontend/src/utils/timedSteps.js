// A timed routine's steps (phase 3 of the timed and family routines plan): the rules every screen
// that shows one reads, so the builder, the Routines tab, the start and the Log screen's Target line
// can never disagree. Pure functions over a step (a builder draft row or a RoutineDto step) and its
// exercise (a catalog row).
//
// A step's SHARED settings live on the step (routine_exercises, V143): stepMode ('countdown' |
// 'until_done'), durationSeconds, restAfterSeconds, note. Each person's weight and reps are theirs
// (routine_step_targets). They mean something only on a routine whose type is 'timed'; on a standard
// routine they are kept, hidden, for when Timed goes back on.

import { formatRestTime } from './datetime';
import { formatTarget, sameTarget, targetSetsText } from './formatSet';
import { LOAD_EXTERNAL, loadTypeOf } from './exerciseLoad';

export const COUNTDOWN = 'countdown';
export const UNTIL_DONE = 'until_done';

export const ROUTINE_TIMED = 'timed';
export const ROUTINE_STANDARD = 'standard';

// Sections and rounds (V147, the routine builder hand-off): a warm-up and a cool-down play once; the
// workout (main) steps play `rounds` times, with an optional rest between rounds (seconds, or "until
// ready": a tap). Absent everywhere (an older cache or draft) is one round and every step main.
export const WARMUP = 'warmup';
export const MAIN = 'main';
export const COOLDOWN = 'cooldown';
export const SECTIONS = [WARMUP, MAIN, COOLDOWN];
export const SECTION_NAMES = { [WARMUP]: 'Warm-up', [MAIN]: 'Workout', [COOLDOWN]: 'Cool-down' };
export const ROUNDS_MAX = 10;

export function sectionOf(step) {
  return step?.section === WARMUP || step?.section === COOLDOWN ? step.section : MAIN;
}

export function sectionRank(section) {
  return section === WARMUP ? 0 : section === COOLDOWN ? 2 : 1;
}

// A routine's (or a draft's) rounds: a whole number from 1 to ROUNDS_MAX, 1 when absent.
export function roundsOf(routine) {
  const n = Math.floor(Number(routine?.rounds));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, ROUNDS_MAX) : 1;
}

// "3 rounds" for a routine whose Workout repeats, else null (the Routines card, Duet, Dec 11).
export function roundsLabel(routine) {
  const rounds = roundsOf(routine);
  return rounds > 1 ? `${rounds} rounds` : null;
}

// Whether a routine shows section headings: a warm-up, a cool-down or two or more rounds. A plain
// routine reads like it always did, one list under "Exercises".
export function hasSections(routine, steps = routine?.exercises ?? routine?.rows ?? []) {
  return roundsOf(routine) > 1 || steps.some((s) => sectionOf(s) !== MAIN);
}

// The step note's limit: routine_exercises.note is NVARCHAR(200) and RoutineExerciseRequest says so.
export const STEP_NOTE_MAX = 200;

// The longest time the app's min:sec wheel can set (DurationWheel), and the column's CHECK.
export const STEP_SECONDS_MAX = 3599;

// Whether a routine (a RoutineDto, or the builder's draft) is a timed one. Absent (a cache from before
// phase 3) is standard.
export function isTimedRoutine(routine) {
  return routine?.routineType === ROUTINE_TIMED || routine?.timed === true;
}

// The library's cardio, by name: there is no "cardio" field, and these keep their real muscles for
// search and the drawing (V129), so the muscle list can't say. The 12 from V128 plus the two older
// cardio-style rows (V93's Jump Rope and Battle Ropes). A household's own exercise counts when its
// muscles include Cardio. timedSteps.test.js checks every name here is a library exercise.
export const LIBRARY_CARDIO = [
  'Air Bike',
  'Battle Rope Double Slam',
  'Battle Ropes',
  'Bike Ride',
  'Elliptical',
  'Jump Rope',
  'Rowing Machine',
  'Run',
  'SkiErg',
  'Stair Climber',
  'Stationary Bike',
  'Treadmill Run',
  'Treadmill Walk',
  'Walk',
];
const CARDIO_NAMES = new Set(LIBRARY_CARDIO.map((n) => n.toLowerCase()));

export function isCardio(exercise) {
  if (!exercise) return false;
  if (CARDIO_NAMES.has(String(exercise.name ?? '').toLowerCase())) return true;
  return [...(exercise.primaryMuscles ?? []), ...(exercise.secondaryMuscles ?? [])].includes('cardio');
}

export function isTimeExercise(exercise) {
  return exercise?.trackingType === 'duration';
}

// What a step starts as the moment it is in a timed routine (Nate, Dec 3): cardio a 5:00 Countdown,
// any other Time exercise a 0:30 Countdown, a rep exercise Until done. No rest and no note.
export function stepDefaults(exercise) {
  if (isTimeExercise(exercise)) {
    return { stepMode: COUNTDOWN, durationSeconds: isCardio(exercise) ? 300 : 30 };
  }
  return { stepMode: UNTIL_DONE, durationSeconds: null };
}

// A step that has never been in a timed routine (no mode yet) gets its defaults; one that has keeps
// what it has. The exercise may be unknown for a moment (a catalog still loading): then nothing is
// filled in, and the next call does it.
export function withStepDefaults(step, exercise) {
  if (step.stepMode === COUNTDOWN || step.stepMode === UNTIL_DONE || !exercise) return step;
  return { ...step, ...stepDefaults(exercise) };
}

// A Countdown step with no time is the builder's amber "Set time"; starting anyway runs it as Until
// done.
export function needsTime(step) {
  return step?.stepMode === COUNTDOWN && !(step.durationSeconds > 0);
}

function countsDown(step) {
  return step?.stepMode === COUNTDOWN && step.durationSeconds > 0;
}

// The rest after a step, in seconds, as it is RUN: none after the last step (the routine ends there),
// none after the last step of a section (`next` in another section: Nate, "no automatic rest, only
// rest when a user enters rest"), and none when unset. Such a step's rest is kept, hidden, in case it
// moves up again.
export function restAfter(step, index, count, next) {
  if (index >= count - 1) return 0;
  if (next && sectionOf(next) !== sectionOf(step)) return 0;
  return step?.restAfterSeconds > 0 ? step.restAfterSeconds : 0;
}

// The routine's total: warm-up + rounds x (the workout's countdowns and the rests inside one round) +
// (rounds - 1) x the rest between rounds + cool-down. `untimed` counts the steps with no time to add
// (Until done, or a Countdown with no time yet) every time they PLAY, like the time beside it: three in
// the workout over 4 rounds are 12, which is what the player's "+ 12 untimed" counts down from (Nate,
// Dec 13; it counted each step once, so the builder said 4 where the player said 13). `untilReady`
// says the rounds wait for a tap. `routine` is a RoutineDto or a draft, for its rounds; absent is one round.
export function routineTotal(steps, routine) {
  const list = steps ?? [];
  const rounds = roundsOf(routine);
  let seconds = 0;
  let untimed = 0;
  list.forEach((step, i) => {
    const times = sectionOf(step) === MAIN ? rounds : 1;
    if (countsDown(step)) seconds += step.durationSeconds * times;
    else untimed += times;
    seconds += restAfter(step, i, list.length, list[i + 1]) * times;
  });
  const repeats = rounds > 1 && list.some((s) => sectionOf(s) === MAIN);
  const untilReady = repeats && routine?.roundRestUntilReady === true;
  if (repeats && !untilReady && routine?.roundRestSeconds > 0) seconds += (rounds - 1) * routine.roundRestSeconds;
  return { seconds, untimed, untilReady };
}

// The builder's bottom bar: "About 13 min" over "plus 3 untimed steps" / "and rests until ready".
// `main` is null when nothing is timed; then the line under it says it all.
export function routineTotalLines(steps, routine) {
  const { seconds, untimed, untilReady } = routineTotal(steps, routine);
  const parts = [];
  if (untimed > 0) parts.push(`plus ${plural(untimed, 'untimed step', 'untimed steps')}`);
  if (untilReady) parts.push(untimed > 0 ? 'and rests until ready' : 'plus rests until ready');
  return { main: seconds > 0 ? `About ${Math.max(1, Math.round(seconds / 60))} min` : null, sub: parts.join(' ') || null };
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// "About 52 min, plus 2 untimed steps" (the plan's wording). Under a minute reads as "About 1 min":
// it is an estimate, never a countdown.
export function formatRoutineTotal(steps, routine) {
  const { seconds, untimed } = routineTotal(steps, routine);
  const untimedText = plural(untimed, 'untimed step', 'untimed steps');
  if (seconds === 0) return untimed === 0 ? null : untimedText.replace(/^./, (c) => c.toUpperCase());
  const about = `About ${Math.max(1, Math.round(seconds / 60))} min`;
  return untimed > 0 ? `${about}, plus ${untimedText}` : about;
}

// The routine's length for the Routines tab ("About 52 min", "About 52 min + 2 untimed"), or null
// when nothing is timed. Untimed steps are said, as the builder and the player say them (Duet run,
// Dec 8: the card alone left them out).
// Rests until ready are said too, as the builder's bar says them (Duet, Dec 11).
export function formatRoutineLength(steps, routine) {
  const { seconds, untimed, untilReady } = routineTotal(steps, routine);
  if (seconds <= 0) return null;
  const about = `About ${Math.max(1, Math.round(seconds / 60))} min`;
  return [about, untimed > 0 ? `${untimed} untimed` : null, untilReady ? 'rests until ready' : null].filter(Boolean).join(' + ');
}

// Which of Your targets a step asks for: a rep exercise weight and reps; a Time exercise that takes a
// weight (a farmer's carry) weight only; any other Time exercise none.
export function targetFieldsFor(exercise) {
  if (!isTimeExercise(exercise)) return { weight: true, reps: true };
  return { weight: loadTypeOf(exercise) === LOAD_EXTERNAL, reps: false };
}

// A different target for each round (V176). A step's `targetSets` lists every round's target from the
// first ({ targetWeight, targetReps, targetUnit }); its first entry is always the step's own three target
// fields, which is all an older build reads. Null or absent: the one target is for every round.
//
// Exactly one target per round, or null where the step has one for all of them: only a Workout step
// that repeats has rounds. A person who planned fewer keeps their last one going, and any past the
// routine's rounds are ignored (whoever manages a family routine can change its rounds under them).
export function roundTargets(step, rounds) {
  return sectionOf(step) === MAIN ? targetsFor(step, rounds) : null;
}

// Exactly `count` targets from the list a step carries, its last one repeated; null when it has no list.
export function targetsFor(step, count) {
  const sets = Array.isArray(step?.targetSets) ? step.targetSets : [];
  if (sets.length < 1 || !(count >= 2)) return null;
  return Array.from({ length: count }, (_, i) => sets[Math.min(i, sets.length - 1)]);
}

// The same, and null too when every round came out alike: that is one target, however it was typed.
export function differingTargets(step, rounds) {
  return ifDiffering(roundTargets(step, rounds));
}

export function ifDiffering(sets) {
  return sets && sets.some((s) => !sameTarget(s, sets[0])) ? sets : null;
}

// ## Targets in a self-paced routine (V180)
//
// A person's target there also has a number of sets (`targetSetCount`), and the `targetSets` list above
// holds one entry per SET. Rounds and sections mean nothing on one. No number is a target kept from when
// the routine was Timed: it is the target for every set, however many are done. A list with no number
// (rounds, then) reads as that many sets.
export const SETS_MAX = 20;
export const SETS_DEFAULT = 3;

export function setCountOf(step) {
  const count = Math.floor(Number(step?.targetSetCount));
  if (count >= 1) return Math.min(count, SETS_MAX);
  const listed = Array.isArray(step?.targetSets) ? step.targetSets.length : 0;
  return listed > 1 ? listed : null;
}

// What a person aims for at one step of a self-paced routine, or null for no target:
//   { count, sets, differ }
// `count` is the number of sets or null (above); `sets` one { targetWeight, targetReps, targetUnit } per
// set, or the one that is for every set. Each holds only what the exercise asks for (targetFieldsFor), so a
// target can be a number of sets and nothing more (a plank). Someone else's is never a target: a family
// routine sends a person with none of their own its creator's reps, with `ownTarget: false`.
export function stepTarget(step, exercise) {
  if (!step || step.ownTarget === false) return null;
  const fields = exercise ? targetFieldsFor(exercise) : { weight: true, reps: true };
  const asked = (t) => ({
    targetWeight: fields.weight ? (t.targetWeight ?? null) : null,
    targetReps: fields.reps ? (t.targetReps ?? null) : null,
    targetUnit: fields.weight ? (t.targetUnit ?? null) : null,
  });
  const count = setCountOf(step);
  const each = ifDiffering(targetsFor(step, count)?.map(asked));
  const sets = each ?? [asked(step)];
  if (count == null && formatTarget(sets[0]) == null) return null;
  return { count, sets, differ: each != null };
}

// The target for the next set at a step with `done` sets logged there, or null once every set has been
// done (what comes after is extra, and starts as it does with no target).
export function targetForNextSet(target, done) {
  if (!target || (target.count != null && done >= target.count)) return null;
  return target.sets[Math.min(done, target.sets.length - 1)];
}

// The number of sets a person aims for at a step, or null: then its first set is enough.
export function stepSetCount(step) {
  return step?.ownTarget === false ? null : setCountOf(step);
}

export function setsLabel(count) {
  return plural(count, 'set', 'sets');
}

// "3 sets · 55 lb × 8", "45×12, 55×10, 65×8 lb", "3 sets · 12 reps", "3 sets"; null for no target.
export function stepTargetText(step, exercise) {
  const target = stepTarget(step, exercise);
  if (!target) return null;
  if (target.differ) return targetSetsText(target.sets, exercise);
  return [target.count != null ? setsLabel(target.count) : null, formatTarget(target.sets[0])].filter(Boolean).join(' · ');
}

// What a routine's own page says a person aims for at a timed step, or null: only their own (stepTarget says why).
export function timedTargetText(step, exercise, rounds) {
  return step.ownTarget === false ? null : targetText(step, exercise, rounds);
}

// The person's targets as text ("135 lb × 10", or every round's where they differ), or null. A Time
// exercise's reps are never shown, and it has one target for every round.
function targetText(step, exercise, rounds) {
  const fields = exercise ? targetFieldsFor(exercise) : { weight: true, reps: true };
  const sets = fields.reps ? differingTargets(step, rounds) : null;
  if (sets) return targetSetsText(sets, exercise);
  return formatTarget({
    targetWeight: fields.weight ? step.targetWeight : null,
    targetUnit: step.targetUnit,
    targetReps: fields.reps ? step.targetReps : null,
  });
}

// A collapsed step's one-line summary in the builder: "6:00", "Until done · 135 lb × 10". The amber
// "Set time" and the rest row are drawn apart from it. `rounds` is the routine's.
export function stepSummary(step, exercise, rounds = 1) {
  const parts = [];
  if (step.stepMode === UNTIL_DONE) parts.push('Until done');
  else if (countsDown(step)) parts.push(formatRestTime(step.durationSeconds));
  const target = targetText(step, exercise, rounds);
  if (target) parts.push(target);
  return parts.join(' · ');
}

// The Log screen's Target line for a step of the routine being followed: what it shows after
// "Target". On a timed routine the countdown's time, the person's own targets and the rest after it
// ("6:00 · rest 1:00", "135 lb × 10 · rest 1:30", every round's where they differ), or null when there is
// nothing to show. Shown, never prefilled: the timed player and its review own a timed routine's numbers.
// A self-paced routine has no such line: its target is the summary card's first page (stepTarget).
export function formatStepTarget(step, { timed = false, restSeconds = 0, exercise = null } = {}) {
  if (!step || !timed) return null;
  const parts = [];
  if (countsDown(step)) parts.push(formatRestTime(step.durationSeconds));
  const sets = differingTargets(step, step.targetSets?.length ?? 1);
  const target = sets ? targetSetsText(sets, exercise) : formatTarget(step);
  if (target) parts.push(target);
  if (restSeconds > 0) parts.push(`rest ${formatRestTime(restSeconds)}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}
