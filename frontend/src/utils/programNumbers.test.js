import { describe, expect, it } from 'vitest';
import { routineForSlot, withWeekTargets } from './programNumbers';
import { programWorkoutOf } from './programPlan';
import { routineAsDone } from './stepAlternatives';

const bench = { id: 1, exerciseId: 10, exerciseName: 'Bench Press', targetWeight: 135, targetReps: 8, targetRepsMax: null, targetUnit: 'lb', targetSetCount: 3, ownTarget: true, note: 'Pause.' };
const row = { id: 2, exerciseId: 20, exerciseName: 'Row', targetWeight: 95, targetReps: 10, targetUnit: 'lb', ownTarget: true };
const routine = { id: 5, name: 'Upper', exercises: [bench, row] };
const heavy = { stepId: 1, targetWeight: 155, targetReps: 4, targetRepsMax: 6, targetUnit: 'lb', targetSets: null, targetSetCount: 5 };
const program = (workout) => ({ id: 9, workouts: [{ id: 31, week: 1, routineId: 5 }, { id: 32, week: 4, routineId: 5, targets: [heavy], ownTargets: true, ...workout }] });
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
    ['somebody else’s', slot, program({ ownTargets: false })],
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
      const [step] = routineAsDone(withWeekTargets(from, [heavy])).exercises;
      expect(step).toMatchObject({ exerciseId: 11, targetWeight: null, targetReps: 4, targetRepsMax: 6, targetSetCount: 5, weekTarget: true });
    }
  });

  it('are named to the server by the workout', () => {
    expect(programWorkoutOf({ key: 'k', program: slot })).toEqual({ programWorkoutId: 32 });
    expect(programWorkoutOf({ key: 'k' })).toEqual({});
  });
});
