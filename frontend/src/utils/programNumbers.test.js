import { describe, expect, it } from 'vitest';
import { plannedExercises, routineForSlot, withWeekTargets } from './programNumbers';
import { programWorkoutOf } from './programPlan';
import { routineAsDone } from './stepAlternatives';

const bench = { id: 1, exerciseId: 10, exerciseName: 'Bench Press', targetWeight: 135, targetReps: 8, targetRepsMax: null, targetUnit: 'lb', targetSetCount: 3, ownTarget: true, note: 'Pause.' };
const row = { id: 2, exerciseId: 20, exerciseName: 'Row', targetWeight: 95, targetReps: 10, targetUnit: 'lb', ownTarget: true };
const routine = { id: 5, name: 'Upper', exercises: [bench, row] };
const heavy = { stepId: 1, targetWeight: 155, targetReps: 4, targetRepsMax: 6, targetUnit: 'lb', targetSets: null, targetSetCount: 5 };
const program = (workout) => ({ id: 9, workouts: [{ id: 31, week: 1, routineId: 5 }, { id: 32, week: 4, routineId: 5, targets: [heavy], ...workout }] });
const slot = { programId: 9, lap: 1, week: 4, workoutId: 32 };

describe("a week's own targets", () => {
  it('stand in for the routine’s at that step, and nowhere else', () => {
    const [first, second] = routineForSlot(routine, slot, [program()]).exercises;
    expect(first).toMatchObject({ targetWeight: 155, targetReps: 4, targetRepsMax: 6, targetSetCount: 5, weekTarget: true, note: 'Pause.' });
    expect(second).toBe(row);
    expect(routine.exercises[0].targetWeight).toBe(135);
  });

  it.each([
    ['a week with none', { ...slot, workoutId: 31 }, program()],
    ['a week that says nothing', slot, program({ targets: null, plan: null })],
    ['a workout holding another routine now', slot, program({ routineId: 6 })],
    ['a program this device doesn’t have', { ...slot, programId: 8 }, program()],
    ['no program at all', undefined, program()],
  ])('leave the routine as it is: %s', (_, from, held) => {
    expect(routineForSlot(routine, from, [held])).toBe(routine);
  });

  it('give whoever does an alternative the sets and reps, never the weight', () => {
    const pushUp = { exerciseId: 11, exerciseName: 'Push-up', trackingType: null };
    const theirs = { ...bench, chosen: pushUp, alternativeTargets: [{ exerciseId: 11, targetReps: 20 }] };
    const done = { ...routine, exercises: [theirs] };
    for (const from of [done, routineAsDone(done)]) {
      const [step] = routineAsDone(withWeekTargets(from, { targets: [heavy] })).exercises;
      expect(step).toMatchObject({ exerciseId: 11, targetWeight: null, targetReps: 4, targetRepsMax: 6, targetSetCount: 5, weekTarget: true });
    }
  });

  // Nate, 2026-12-28: "Yes, show them as the target". Their own still win.
  it('the program’s own stand in for the routine’s plan, never for the person’s targets', () => {
    const plan = [{ stepId: 1, setCount: 2, sets: [{ reps: 6, repsMax: 8 }] }, { stepId: 2, setCount: 2, sets: [{ reps: 6 }] }];
    const planned = { ...bench, targetWeight: null, targetReps: null, targetUnit: null, targetSetCount: null, ownTarget: false, plan: { setCount: 3, sets: [{ reps: 10 }] } };
    const theirs = { ...routine, exercises: [planned, row] };
    for (const from of [theirs, routineAsDone(theirs)]) {
      const [step, own] = routineForSlot(from, slot, [program({ targets: null, plan })]).exercises;
      expect(step).toMatchObject({ targetReps: 6, targetRepsMax: 8, targetSetCount: 2, planTarget: true, weekTarget: true });
      expect(own).toMatchObject({ targetWeight: 95, targetReps: 10 });
      expect(own.weekTarget).toBeUndefined();
    }
  });

  it('name the exercises the weeks to come have a weight for', () => {
    const once = { ...program(), timesAround: 1 };
    expect([...plannedExercises(once, [routine])]).toEqual([10]);
    const done = [{ key: 'k', kind: 'DONE', lap: 1, workoutId: 32, happenedAt: '2026-12-21T10:00:00Z' }];
    expect([...plannedExercises({ ...once, mine: { entries: done } }, [routine])]).toEqual([]);
    expect([...plannedExercises(null, [routine])]).toEqual([]);
  });

  it('are named to the server by the workout', () => {
    expect(programWorkoutOf({ key: 'k', program: slot })).toEqual({ programWorkoutId: 32 });
    expect(programWorkoutOf({ key: 'k', program: { ...slot, lap: 2, weekNumber: 12 } })).toEqual({ programWorkoutId: 32, programWeek: 12 });
    expect(programWorkoutOf({ key: 'k' })).toEqual({});
  });
});
