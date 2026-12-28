import { describe, expect, it } from 'vitest';
import { routineFromShared } from './sharedRoutine';

// A shared routine in the shape the routine page draws. A shared step carries an exercise NAME, never
// the sharer's ids, so the same exercise twice is one entry, counted once like the page counts it.
describe('routineFromShared', () => {
  const shared = {
    code: 'AbCdE12345',
    name: 'Core',
    routineType: 'timed',
    rounds: 2,
    roundRestSeconds: 30,
    roundRestUntilReady: false,
    exercises: [
      { exerciseName: 'Plank', trackingType: 'duration', stepMode: 'countdown', durationSeconds: 60, imageKey: 'plank', note: 'Squeeze' },
      { exerciseName: 'Side Plank', trackingType: 'duration', stepMode: 'countdown', durationSeconds: 45, section: 'main' },
      { exerciseName: 'Plank', trackingType: 'duration', stepMode: 'until_done' },
    ],
  };

  it('keeps the routine and every step, in order', () => {
    const { routine } = routineFromShared(shared);
    expect(routine).toMatchObject({ name: 'Core', routineType: 'timed', rounds: 2, roundRestSeconds: 30, family: false });
    expect(routine.exercises.map((s) => s.exerciseName)).toEqual(['Plank', 'Side Plank', 'Plank']);
    expect(routine.exercises[0]).toMatchObject({ stepMode: 'countdown', durationSeconds: 60, note: 'Squeeze' });
    expect(routine.exercises[2].stepMode).toBe('until_done');
  });

  it('has the plan’s sets and reps as the target of whoever opens it', () => {
    const [first, second] = routineFromShared({ ...shared, exercises: [{ exerciseName: 'Row', plan: { setCount: 3, sets: [{ reps: 8, repsMax: 10 }] } }, { exerciseName: 'Curl', plan: null }] }).routine.exercises;
    expect(first).toMatchObject({ targetSetCount: 3, targetReps: 8, targetRepsMax: 10, targetWeight: null });
    expect(second.targetReps).toBeUndefined();
  });

  it('looks exercises up by name and measure, once each', () => {
    const { routine, exerciseById } = routineFromShared(shared);
    expect(exerciseById.size).toBe(2);
    expect(routine.exercises[0].exerciseId).toBe(routine.exercises[2].exerciseId);
    expect(exerciseById.get(routine.exercises[0].exerciseId)).toMatchObject({ name: 'Plank', imageKey: 'plank' });
  });

  it('carries what a workout type is suggested from, even when an exercise is an alternative first', () => {
    const { routine, exerciseById } = routineFromShared({
      ...shared,
      tags: ['HIIT'],
      suggestedTagOff: true,
      exercises: [
        { exerciseName: 'Side Plank', trackingType: 'duration', primaryMuscles: ['obliques'], alternatives: [{ exerciseName: 'Plank', trackingType: 'duration' }] },
        { exerciseName: 'Plank', trackingType: 'duration', imageKey: 'plank', primaryMuscles: ['abs'], countsTowardMuscles: true, distanceStyle: null },
      ],
    });
    expect(routine).toMatchObject({ tags: ['HIIT'], suggestedTagOff: true });
    expect(exerciseById.get(routine.exercises[1].exerciseId)).toMatchObject({ primaryMuscles: ['abs'], countsTowardMuscles: true });
  });

  it('copes with nothing', () => {
    const { routine, exerciseById } = routineFromShared(null);
    expect(routine.exercises).toEqual([]);
    expect(exerciseById.size).toBe(0);
  });
});
