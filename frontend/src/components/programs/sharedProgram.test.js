import { describe, expect, it } from 'vitest';
import { planOf } from '../../utils/programPlan';
import { withWeekTargets } from '../../utils/programNumbers';
import { programFacts, programFromShared, programPicture } from './sharedProgram';

const step = (exerciseName, seconds) => ({ exerciseName, trackingType: 'strength', section: 'main', stepMode: 'countdown', durationSeconds: seconds, imageKey: null });
const timed = (name, minutes, exercise) => ({ code: null, name, routineType: 'timed', rounds: 1, exercises: [step(exercise, minutes * 60), step('Plank', 5)] });
const shared = (routines, workouts, timesAround = 1) => ({ code: 'AbCdE12345', name: 'Strong', note: null, timesAround, sharedBy: 'Pat', creator: null, routines, workouts });
const at = (...pairs) => pairs.map(([week, routine]) => ({ week, routine }));
const PUSH = timed('Push', 20, 'Dumbbell Floor Press');
const LEGS = timed('Legs', 22, 'Dumbbell Goblet Squat');
const words = (s, options) => {
  const { lead, rest } = programFacts(programFromShared(s), options);
  return [lead, ...rest].join(' · ').replace(/\u00a0/g, ' ');
};

describe('a shared program', () => {
  it("is drawn by the program's own screens, started by nobody", () => {
    const { program, routines, exerciseById } = programFromShared(shared([PUSH, LEGS], at([1, 0], [1, 1], [2, 0]), 2));
    const plan = planOf(program);
    expect(plan.weeks.map((w) => w.slots.map((s) => routines[s.workout.routineId].name))).toEqual([['Push', 'Legs'], ['Push'], ['Push', 'Legs'], ['Push']]);
    expect(program.mine).toBeNull();
    expect([...exerciseById.values()].map((e) => e.name)).toEqual(['Dumbbell Floor Press', 'Plank', 'Dumbbell Goblet Squat']);
  });

  it('shows a workout with that week’s sets and reps', () => {
    const planned = { ...PUSH, exercises: [{ ...PUSH.exercises[0], plan: { setCount: 3, sets: [{ reps: 8 }] } }, PUSH.exercises[1]] };
    const { program, routines } = programFromShared(shared([planned], [{ week: 1, routine: 0 }, { week: 2, routine: 0, plan: [{ step: 0, setCount: 2, sets: [{ reps: 5 }] }] }]));
    const reps = program.workouts.map((w) => withWeekTargets(routines[w.routineId], w).exercises[0].targetReps);
    expect(reps).toEqual([8, 5]);
  });

  it('says its weeks, how many a week and how long, and only what is so of all of them', () => {
    const even = shared([PUSH, LEGS], at([1, 0], [1, 1], [2, 1], [2, 0]), 3);
    expect(words(even)).toBe('6 weeks · 2 workouts a week · About 22 min');
    expect(words(even, { short: true })).toBe('6 weeks · 2 a week · About 22 min');
    expect(words(shared([PUSH, timed('Long', 45, 'Plank')], at([1, 0], [1, 1], [2, 1])))).toBe('2 weeks · 3 workouts · 20 to 45 min');
    expect(words(shared([PUSH, { ...LEGS, routineType: 'standard' }], at([1, 0], [1, 1])))).toBe('1 week · 2 workouts a week');
    expect(words(shared([PUSH], at([1, 0]), 4))).toBe('4 weeks · 1 workout a week · About 20 min');
  });

  it('says No equipment when every exercise is done with bodyweight', () => {
    const squat = (loadType) => shared([{ ...PUSH, exercises: [{ ...step('Air Squat', 60), loadType }] }], at([1, 0]));
    expect(programFacts(programFromShared(squat('bodyweight'))).equipment).toBe('No equipment');
    expect(programFacts(programFromShared(squat('external'))).equipment).toBeNull();
  });

  it('is pictured by its workouts first, and then what else is in them', () => {
    const { routines } = programFromShared(shared([PUSH, LEGS], at([1, 0], [1, 1])));
    expect(programPicture(routines, 4).exercises.map((s) => s.exerciseName)).toEqual(['Dumbbell Floor Press', 'Dumbbell Goblet Squat', 'Plank']);
  });
});
