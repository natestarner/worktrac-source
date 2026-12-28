import { routineFromShared } from '../routines/sharedRoutine';
import { weeksIn } from '../../utils/programPlan';
import { count, pictureStep } from '../../utils/programWords';
import { keepNumbersWithWords, routineEquipment } from '../../utils/routineCard';
import { isTimedRoutine, routineTotal } from '../../utils/timedSteps';

// A shared program (SharedProgramDto) in the shapes the program's own screens draw: the program as planOf reads
// it, started by nobody, with each routine and the exercises in them as a shared routine's page has them. A
// workout's id is its place, and a routine's too: the sharer's own are never sent. Pure.
export function programFromShared(shared) {
  const exerciseById = new Map();
  const routines = shared.routines.map((r, id) => {
    const own = routineFromShared(r);
    own.exerciseById.forEach((exercise, key) => {
      if (!exerciseById.get(key)?.primaryMuscles) exerciseById.set(key, exercise);
    });
    return { ...own.routine, id };
  });
  const program = {
    id: null,
    name: shared.name,
    note: shared.note,
    cover: shared.cover ?? null,
    timesAround: shared.timesAround,
    workouts: shared.workouts.map((w, id) => ({
      id,
      week: w.week,
      routineId: w.routine,
      name: routines[w.routine].name,
      plan: w.plan?.map(({ step, ...plan }) => ({ stepId: routines[w.routine].exercises[step]?.id, ...plan })), // V227
    })),
    weeks: shared.weekNames, // absent from a server before names
    mine: null,
  };
  return { program, routines, exerciseById };
}

// The facts under a shared program's name: "6 weeks", then "5 workouts a week", "About 20 min" and the equipment.
// `short`, on a card: "5 a week". Nothing is said that isn't so of every week, or every workout.
export function programFacts({ program, routines, exerciseById }, { short = false } = {}) {
  const weeks = weeksIn(program);
  const perWeek = Array.from({ length: weeks }, (_, i) => program.workouts.filter((w) => w.week === i + 1).length);
  const even = perWeek.every((n) => n === perWeek[0]);
  const size = !even
    ? count(program.workouts.length * program.timesAround, 'workout')
    : short
      ? `${perWeek[0]} a week`
      : `${count(perWeek[0], 'workout')} a week`;
  return {
    lead: keepNumbersWithWords(count(weeks * program.timesAround, 'week')),
    rest: [size, lengthOf(routines)].filter(Boolean).map(keepNumbersWithWords),
    equipment: routineEquipment({ exercises: routines.flatMap((r) => r.exercises) }, exerciseById),
  };
}

// "About 20 min" (the middle one), or "15 to 30 min" when they differ by more than a few. Null when any of them isn't timed.
function lengthOf(routines) {
  const minutes = routines.map((r) => (isTimedRoutine(r) ? Math.round(routineTotal(r.exercises, r).seconds / 60) : 0));
  const [least, most] = [Math.min(...minutes), Math.max(...minutes)];
  if (least < 1) return null;
  if (most - least > 5) return `${least}\u00a0to\u00a0${most} min`;
  const inOrder = [...minutes].sort((a, b) => a - b);
  return `About ${inOrder[Math.floor(inOrder.length / 2)]} min`;
}

// What it is pictured by, as a routine's drawings are drawn: the exercise each of its first workouts is
// (pictureStep), then others in the first until there are `limit`.
export function programPicture(routines, limit) {
  const seen = new Set();
  const steps = [...routines.map(pictureStep), ...routines.flatMap((r) => r.exercises)].filter(
    (step) => step && !seen.has(step.exerciseId) && seen.add(step.exerciseId),
  );
  return { exercises: steps.slice(0, limit) };
}
