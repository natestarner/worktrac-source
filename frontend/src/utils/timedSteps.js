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
import { formatTarget, repRange, sameTarget, targetSetsText } from './formatSet';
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

// ## Circuits (V206)
//
// The Workout is one or more circuits, each a group of exercises with its own name, rounds and rest:
//   { id, name, rounds, oneAtATime, roundRestSeconds, roundRestUntilReady, restAfterSeconds, restAfterUntilReady }
// and each Workout step names its own by `circuitId`. `oneAtATime` is every set of one exercise, then the
// next. The rest after is the one before the NEXT circuit, so the last one's is never played.
//
// A Workout that is one plain group has no `circuits`: the routine's own rounds and rest say it, as before
// circuits. So nothing asks for `routine.circuits`; everything asks `circuitsOf`, `groupsOf` or `roundsAt`.
//
// In a self-paced routine a circuit that repeats is to go around by
// hand, and one that doesn't is only the exercises between them (`routineLoops.js`). Its rests are kept, hidden,
// for when Timed goes on. The routine's own rounds have never shown there and still don't.
export const CIRCUIT_ROUNDS_MAX = 20;
export const CIRCUIT_NAME_MAX = 30;

// Whether the routine needs a list of circuits: the server's rule (CircuitDto#isPlain).
export function hasCircuits(routine) {
  const circuits = routine?.circuits ?? [];
  return circuits.length > 1 || circuits.some((c) => c.name?.trim() || c.oneAtATime || c.rounds > (isTimedRoutine(routine) ? ROUNDS_MAX : 1));
}

// Said to be self-paced, by a RoutineDto or a draft: its rounds are kept, hidden, and none are played.
const isSelfPaced = (routine) => routine?.routineType === ROUTINE_STANDARD || routine?.timed === false;

// The Workout's circuits in order, always at least one.
export function circuitsOf(routine) {
  if (routine?.circuits?.length > 0) return routine.circuits;
  return [
    {
      id: null,
      name: null,
      rounds: isSelfPaced(routine) ? 1 : roundsOf(routine),
      oneAtATime: false,
      roundRestSeconds: routine?.roundRestSeconds ?? null,
      roundRestUntilReady: routine?.roundRestUntilReady === true,
      restAfterSeconds: null,
      restAfterUntilReady: false,
    },
  ];
}

export function circuitIndexOf(step, circuits) {
  const i = circuits.findIndex((c) => c.id === (step?.circuitId ?? null));
  return i === -1 ? circuits.length - 1 : i;
}

// How many times a step plays.
export function roundsAt(routine, step) {
  if (sectionOf(step) !== MAIN) return 1;
  const circuits = circuitsOf(routine);
  return circuits[circuitIndexOf(step, circuits)].rounds;
}

// Whether a circuit is only exercises on their own: plain rows, with no box around them (Nate, 2026-12-28). In a
// timed routine that is any that plays once, and one exercise done for several sets, unless it was given a name.
// `boxed` is the builder's own mark on a circuit being made or taken apart there: a box with one exercise in it.
export function isLoose(circuit, count, timed = true) {
  if (circuit.boxed) return false;
  return timed ? !circuit.name?.trim() && (circuit.rounds < 2 || count === 1) : circuit.rounds < 2;
}

// Two exercises to go around are what lifters call a superset, three or more a circuit, with a clock or without one
// (Nate, 2026-12-29). `sets` is every set of one before the next, which older routines could have.
export const loopWord = (count, sets = false) => (count === 2 && !sets ? 'superset' : 'circuit');
export const LoopWord = (count, sets) => (loopWord(count, sets) === 'superset' ? 'Superset' : 'Circuit');

// One being made in the builder isn't one or the other yet, until it has two exercises.
export const SUPERSET_OR_CIRCUIT = 'Superset/circuit';

// What a circuit is called: its own name, or "Superset" or "Circuit", numbered where there are several of the same. One
// exercise on its own (`only`, its name) goes by that, and several on their own by nothing. `counts` is how many
// exercises each circuit has.
export function circuitName(circuits, i, counts, only, timed = true) {
  const { name, boxed } = circuits[i];
  if (name?.trim()) return name.trim();
  const loose = (n) => isLoose(circuits[n], counts[n], timed);
  if (loose(i)) return timed && circuits.length > 1 && counts[i] === 1 ? (only ?? null) : null;
  if (counts[i] < 2) return boxed ? SUPERSET_OR_CIRCUIT : (only ?? null);
  const word = (n) => LoopWord(counts[n], circuits[n].oneAtATime);
  const same = circuits.map((_, n) => n).filter((n) => !loose(n) && counts[n] > 1 && word(n) === word(i));
  return same.length > 1 ? `${word(i)} ${same.indexOf(i) + 1}` : word(i);
}

// How a routine reads from top to bottom, for every screen that draws one: its warm-up, each circuit and its
// cool-down, those with steps in them. `routine` is a RoutineDto or a draft, `nameOf` a step's exercise name.
//   { key, section, circuit, index, count, name, single, loose, last, rounds, steps: [{ step, index }] }
// `circuit` and `index` are null in a warm-up and cool-down; `count` is how many circuits there are; `single` is a circuit that goes by its one
// exercise's name, `loose` one that is only exercises on their own (isLoose); `steps[].index` is the step's place in the routine.
export function groupsOf(routine, steps = routine?.exercises ?? [], nameOf = (s) => s.exerciseName) {
  const circuits = circuitsOf(routine);
  const placed = steps.map((step, index) => ({ step, index }));
  const inSection = (section) => placed.filter(({ step }) => sectionOf(step) === section);
  const once = (section) => ({ key: section, section, circuit: null, index: null, count: circuits.length, name: SECTION_NAMES[section], single: false, loose: false, last: false, rounds: 1, steps: inSection(section) });
  const lists = circuits.map((_, i) => inSection(MAIN).filter(({ step }) => circuitIndexOf(step, circuits) === i));
  const counts = lists.map((list) => list.length);
  const groups = circuits.map((circuit, i) => ({
    key: `circuit-${circuit.id ?? 'only'}`,
    section: MAIN,
    circuit,
    index: i,
    count: circuits.length,
    name: circuitName(circuits, i, counts, lists[i][0] && nameOf(lists[i][0].step), isTimedRoutine(routine)),
    single: counts[i] === 1 && !circuit.name?.trim() && !circuit.boxed,
    loose: isLoose(circuit, counts[i], isTimedRoutine(routine)),
    last: i === circuits.length - 1,
    rounds: circuit.rounds,
    steps: lists[i],
  }));
  return [once(WARMUP), ...groups, once(COOLDOWN)].filter((g) => g.steps.length > 0);
}

/** The groups as they are drawn: exercises on their own that follow each other are one list. `join` adds a group to it. */
export function joinLoose(groups, join) {
  const lists = [];
  for (const group of groups) {
    const before = lists[lists.length - 1];
    if (group.loose && before?.loose) lists[lists.length - 1] = join(before, group);
    else lists.push(group);
  }
  return lists;
}

/** What an exercise done for several sets on its own says of its circuit: ["3 sets", "rest 0:30 between"], or [] done once. */
export function ownSets(rounds, roundRest) {
  if (!(rounds > 1)) return [];
  const between = restText(roundRest);
  return [`${rounds} sets`, ...(between ? [`rest ${between.replace('Until', 'until')} between`] : [])];
}

// One rest, however it is kept: { seconds, untilReady }, or null for none.
export function restOf(seconds, untilReady) {
  if (untilReady) return { seconds: null, untilReady: true };
  return seconds > 0 ? { seconds, untilReady: false } : null;
}
export const roundRestOf = (circuit) => restOf(circuit?.roundRestSeconds, circuit?.roundRestUntilReady);
export const restAfterCircuit = (circuit) => restOf(circuit?.restAfterSeconds, circuit?.restAfterUntilReady);

export function restText(rest) {
  if (!rest) return null;
  return rest.untilReady ? 'Until ready' : formatRestTime(rest.seconds);
}

// "3 rounds", or "3 sets" where an exercise is done set after set; "Plays once".
export function repeatsText(circuit, count) {
  if (circuit.rounds < 2) return 'Plays once';
  if (count === 1) return `${circuit.rounds} sets`;
  return circuit.oneAtATime ? `${circuit.rounds} sets of each` : `${circuit.rounds} rounds`;
}

// Where a set is one exercise done again rather than a time around: "Set 2 of 3", not "Round 2 of 3".
export const countsSets = (circuit, count) => !!circuit?.oneAtATime || count === 1;

// A routine's (or a draft's) rounds: a whole number from 1 to ROUNDS_MAX, 1 when absent.
export function roundsOf(routine) {
  const n = Math.floor(Number(routine?.rounds));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, ROUNDS_MAX) : 1;
}

// Whether a group is a circuit to a person, for a count of them: it has a name of its own, or several exercises that
// repeat. A walk between two circuits isn't one, nor is a plank for three sets.
export const isCircuit = ({ circuit, rounds, steps }) => !!circuit && (!!circuit.name?.trim() || (rounds > 1 && steps.length > 1));

// "2 circuits" or "1 superset · 1 circuit", or "3 rounds" for a routine that is one, else null (the Routines card, Duet, Dec 11).
export function roundsLabel(routine) {
  if (routine?.circuits?.length > 1) {
    const words = groupsOf(routine).filter(isCircuit).map((g) => loopWord(g.steps.length, g.circuit.oneAtATime));
    const counted = ['superset', 'circuit'].map((word) => [words.filter((w) => w === word).length, word]).filter(([n]) => n > 0);
    return counted.map(([n, word]) => `${n} ${word}${n === 1 ? '' : 's'}`).join(' · ') || null;
  }
  const [circuit] = circuitsOf(routine);
  return circuit.rounds > 1 ? repeatsText(circuit) : null;
}

// Whether there is a warm-up or a cool-down. The Workout has its heading either way, always by that name (Nate,
// 2026-12-28: "just pick one and keep it consistent"), in both kinds of routine.
export const namesSections = (steps) => steps.some((s) => sectionOf(s) !== MAIN);

// Whether a routine uses what only the timed player plays: a warm-up, a cool-down, circuits or rounds.
export function hasSections(routine, steps = routine?.exercises ?? routine?.rows ?? []) {
  return hasCircuits(routine) || roundsOf(routine) > 1 || namesSections(steps);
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

// What a Countdown starts at where nothing says better.
export const COUNTDOWN_SECONDS = 30;

// What a step starts as the moment it is in a timed routine (Nate, Dec 3): cardio a 5:00 Countdown,
// any other Time exercise a 0:30 Countdown, a rep exercise Until done. No rest and no note.
export function stepDefaults(exercise) {
  if (isTimeExercise(exercise)) {
    return { stepMode: COUNTDOWN, durationSeconds: isCardio(exercise) ? 300 : COUNTDOWN_SECONDS };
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

// The routine's total: every group's countdowns and the rests inside it, the rest between its rounds, and the
// rest before the next circuit. `untimed` counts the steps with no time to add (Until done, or a Countdown
// with no time yet) every time they PLAY, like the time beside it: three in the workout over 4 rounds are 12,
// which is what the player's "+ 12 untimed" counts down from (Nate, Dec 13; it counted each step once, so the
// builder said 4 where the player said 13). `untilReady` says a rest waits for a tap. `routine` is a
// RoutineDto or a draft, for its circuits; absent is one round.
export function routineTotal(steps, routine) {
  let seconds = 0;
  let untimed = 0;
  let untilReady = false;
  const addRest = (rest, times) => {
    if (times < 1 || !rest) return;
    if (rest.untilReady) untilReady = true;
    else seconds += rest.seconds * times;
  };
  for (const group of groupsOf(routine ?? { routineType: ROUTINE_TIMED }, steps ?? [])) {
    const { circuit, rounds } = group;
    const count = group.steps.length;
    group.steps.forEach(({ step }, i) => {
      if (countsDown(step)) seconds += step.durationSeconds * rounds;
      else untimed += rounds;
      // One at a time, an exercise's own rest comes once, before the next one.
      if (i < count - 1) addRest(restOf(step.restAfterSeconds), circuit?.oneAtATime ? 1 : rounds);
    });
    addRest(roundRestOf(circuit), (rounds - 1) * (circuit?.oneAtATime ? count : 1));
    if (!group.last) addRest(restAfterCircuit(circuit), 1);
  }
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
// set, or the one that is for every set, with the top of a range of reps as `targetRepsMax` (V221). Each holds only what the exercise asks for (targetFieldsFor), so a
// target can be a number of sets and nothing more (a plank). `plan: true` where the reps are the plan's and not the
// person's own (planTargets.js, which put them on the step). A step it hasn't been through says `ownTarget: false`
// with the creator's reps on it, as a family routine has sent them to older builds: those are no target.
//
// A hold's time (`targetSeconds`) is the step's own, so it is there for everyone, with or without a target of
// theirs: the time the routine gives it, which is all "0:45" on somebody's plan ever meant.
//
// In a superset or circuit (`rounds`, routineLoops.js) its rounds are the number of sets, and a target that is
// only a number of sets is none: the rounds say it.
export function stepTarget(step, exercise, rounds = 1) {
  if (!step) return null;
  const seconds = holdSeconds(step, exercise);
  const theirs = step.ownTarget === false ? {} : step;
  if (theirs !== step && seconds == null) return null;
  const fields = exercise ? targetFieldsFor(exercise) : { weight: true, reps: true };
  const asked = (t) => {
    const { low, high } = fields.reps ? repRange(t) : {};
    return {
      targetWeight: fields.weight ? (t.targetWeight ?? null) : null,
      targetReps: low ?? null,
      ...(high != null ? { targetRepsMax: high } : {}),
      targetUnit: fields.weight ? (t.targetUnit ?? null) : null,
      ...(seconds != null ? { targetSeconds: seconds } : {}),
    };
  };
  const count = rounds > 1 ? rounds : setCountOf(theirs);
  const each = ifDiffering(targetsFor(theirs, count)?.map(asked));
  const sets = each ?? [asked(theirs)];
  if ((count == null || rounds > 1) && sets.every((set) => formatTarget(set) == null)) return null;
  return { count, sets, differ: each != null, ...(step.planTarget ? { plan: true } : {}) };
}

// How long a self-paced routine says to hold a step (or run, or row), or null. Only for an exercise measured in
// time: a rep exercise's countdown belongs to the timed player.
export function holdSeconds(step, exercise) {
  return isTimeExercise(exercise ?? step) && countsDown(step) ? step.durationSeconds : null;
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
export function stepTargetText(step, exercise, rounds = 1) {
  const target = stepTarget(step, exercise, rounds);
  if (!target) return null;
  if (target.differ) return targetSetsText(target.sets, exercise);
  return [target.count != null && rounds < 2 ? setsLabel(target.count) : null, formatTarget(target.sets[0])].filter(Boolean).join(' · ');
}

// What a routine's own page says a person aims for at a timed step, or null.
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
    targetRepsMax: fields.reps ? step.targetRepsMax : null,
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

