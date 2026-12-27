// What type of workout a routine is ("Upper push", "HIIT"), said on its card and page: Nate, Dec 27, "make
// sure it is obvious to the user what type of workout it is". Huddle suggests one from the exercises; the
// household's own tags sit beside it. Pure functions, and the ONLY place a type is suggested: the server never
// works one out, so nothing here can disagree with it. Works from what this device already holds, so it reads
// the same with no connection.
import { compareTagNames } from './tagOrder';
import { exerciseMuscles } from './muscles';
import { writtenStep } from './stepAlternatives';
import { COUNTDOWN, MAIN, isCardio, isTimedRoutine, sectionOf } from './timedSteps';

// Huddle's own types, in the order they are listed. The server holds the same names (RoutineTags.java, whose
// test reads this list): they are all that a link, Explore and a private client's copy may carry.
export const WORKOUT_TYPES = [
  { code: 'full', name: 'Full body' },
  { code: 'upper', name: 'Upper body' },
  { code: 'push', name: 'Upper push' },
  { code: 'pull', name: 'Upper pull' },
  { code: 'lower', name: 'Lower body' },
  { code: 'core', name: 'Core' },
  { code: 'hiit', name: 'HIIT' },
  { code: 'cardio', name: 'Cardio' },
  { code: 'mobility', name: 'Mobility' },
];

const LOWER = new Set(['glutes', 'quads', 'hamstrings', 'calves', 'abductors', 'adductors']);
const PUSH = new Set(['chest', 'shoulders', 'triceps']);
const PULL = new Set(['upper_back', 'lats', 'rear_delts', 'biceps', 'traps', 'forearms']);
// Moves that raise the heart rate, read from the name as equipment is (exerciseEquipment.js).
const FAST = /jump|\bhop|burpee|jack|high knees|butt kick|mountain climber|skater|battle rope|slam|swing|sprint|broad|plyo|bounds?\b/i;

// The shares below were set against 541 real workouts whose title says what they are; it agreed with 33 of the
// 43 whose exercises are nearly all in the library, and says nothing rather than guess for most of the rest.
const KNOWN = 0.5; // of the exercises, with muscles listed, or no type at all
const LIMB = 0.7; // of the arm and leg work, to be upper or lower
const SIDE = 0.8; // of the upper work, to be push or pull
const MOSTLY = 0.6; // core, or mobility
const HALF = 0.5; // cardio
const FAST_SHARE = 0.4; // of the moves, for short intervals to be HIIT

// Times that can be HIIT: a minute of work at most, then a rest not much longer than it.
const isShortInterval = (step) =>
  step?.durationSeconds <= 60 && step.restAfterSeconds > 0 && step.restAfterSeconds <= step.durationSeconds * 1.5;

function codeFor(exercises, interval) {
  const count = { lower: 0, push: 0, pull: 0, core: 0, full: 0, cardio: 0, mobility: 0, fast: 0, known: 0 };
  for (const exercise of exercises) {
    const { primary } = exerciseMuscles(exercise);
    if (!primary.length) continue;
    count.known++;
    if (FAST.test(exercise.name)) count.fast++;
    // Its MAIN muscles only: a burpee works the heart too, and is still a strength move here.
    if (exercise.distanceStyle || isCardio({ name: exercise.name, primaryMuscles: primary })) count.cardio++;
    else if (exercise.countsTowardMuscles === false) count.mobility++;
    else if (primary.includes('full_body')) count.full++;
    // The first muscle is the one the exercise is for: a deadlift is legs, whatever else it works.
    else if (LOWER.has(primary[0])) count.lower++;
    else if (PUSH.has(primary[0])) count.push++;
    else if (PULL.has(primary[0])) count.pull++;
    else count.core++;
  }
  const { known, lower, push, pull, core } = count;
  if (!known || known / exercises.length < KNOWN) return null;
  if (count.mobility / known >= MOSTLY) return 'mobility';
  if (interval && exercises.length >= 3 && count.fast / known >= FAST_SHARE) return 'hiit';
  if (count.cardio / known >= HALF) return 'cardio';
  const upper = push + pull;
  const limbs = upper + lower + count.full;
  if (!limbs) return core ? 'core' : null;
  if (core / (limbs + core) >= MOSTLY) return 'core';
  if (lower / limbs >= LIMB && upper <= 1) return 'lower';
  if (upper / limbs >= LIMB && lower <= 1) return push / upper >= SIDE ? 'push' : pull / upper >= SIDE ? 'pull' : 'upper';
  return 'full';
}

// Huddle's suggestion for a routine (a RoutineDto, a shared one, or the builder's draft): one of the names above,
// or null when the exercises don't say. From the Workout part alone (all of it, when that is empty), and from the
// exercises the routine asks for, never one somebody does instead: it is the same for everyone.
// `exerciseOf(id)` is the catalog's row, with its muscles.
export function suggestedType(routine, exerciseOf) {
  const timed = isTimedRoutine(routine);
  const steps = (routine?.exercises ?? routine?.rows ?? []).map(writtenStep);
  const main = timed ? steps.filter((step) => sectionOf(step) === MAIN) : steps;
  const used = main.length ? main : steps;
  const exercises = [...new Set(used.map((step) => step.exerciseId))].map((id) => exerciseOf(id) ?? {});
  const countdown = timed ? used.find((step) => step.stepMode === COUNTDOWN && step.durationSeconds > 0) : null;
  const code = codeFor(exercises, isShortInterval(countdown));
  return WORKOUT_TYPES.find((type) => type.code === code)?.name ?? null;
}

// Two names are one tag in any case, as the server compares them (TagService.getOrCreate).
const fold = (name) => name.trim().toLowerCase();
export const sameTag = (a, b) => a != null && b != null && fold(a) === fold(b);

const placeOf = (name) => WORKOUT_TYPES.findIndex((type) => sameTag(type.name, name));
export const isWorkoutType = (name) => placeOf(name) !== -1;

// The tags as every screen lists them: the suggestion (unless it was taken off), then Huddle's other types in their
// own order, then the household's own, A to Z.
export function orderedTags({ tags, suggestedTagOff }, suggestion) {
  const own = (tags ?? []).filter((name) => !isWorkoutType(name)).sort((a, b) => compareTagNames({ name: a }, { name: b }));
  const first = suggestedTagOff ? null : suggestion;
  const types = WORKOUT_TYPES.map((type) => type.name).filter(
    (name) => name !== first && (tags ?? []).some((tag) => sameTag(tag, name)),
  );
  return [...(first ? [first] : []), ...types, ...own];
}

export function routineTags(routine, exerciseOf) {
  return orderedTags(routine ?? {}, suggestedType(routine, exerciseOf));
}
