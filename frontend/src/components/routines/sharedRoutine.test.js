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

  it('looks exercises up by name and measure, once each', () => {
    const { routine, exerciseById } = routineFromShared(shared);
    expect(exerciseById.size).toBe(2);
    expect(routine.exercises[0].exerciseId).toBe(routine.exercises[2].exerciseId);
    expect(exerciseById.get(routine.exercises[0].exerciseId)).toMatchObject({ name: 'Plank', imageKey: 'plank' });
  });

  it('copes with nothing', () => {
    const { routine, exerciseById } = routineFromShared(null);
    expect(routine.exercises).toEqual([]);
    expect(exerciseById.size).toBe(0);
  });
});
