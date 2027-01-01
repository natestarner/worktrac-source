import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastWorkout, workoutAsRoutine, workoutWhen } from './lastWorkout';

const NOW = new Date(2026, 11, 28, 9, 0);

// The words leave the year off only within this year, so today is pinned.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => vi.useRealTimers());
const at = (day, hour = 18) => new Date(2026, 11, day, hour).toISOString();
const bench = { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 100, reps: 8 }, { weight: 100, reps: 8 }, { weight: 45, reps: 10, warmup: true }] };
const press = { exerciseId: 2, exerciseName: 'Overhead Press', sets: [{ weight: 65, reps: 8 }] };
const own = { exerciseId: 3, exerciseName: 'My Own Thing', sets: [{ weight: 0, reps: 8 }] };
const workout = (day, entries = [bench], extra) => ({ id: day, startedAt: at(day), endedAt: at(day, 19), entries, ...extra });
const library = new Map(
  [
    { id: 1, name: 'Bench Press', primaryMuscles: ['chest'] },
    { id: 2, name: 'Overhead Press', primaryMuscles: ['shoulders'] },
    { id: 3, name: 'My Own Thing' },
  ].map((e) => [e.id, e]),
);
const exerciseOf = (id) => library.get(id);

describe('lastWorkout', () => {
  it('is the newest finished workout with something in it', () => {
    const history = [workout(27, [bench], { endedAt: null }), workout(26, []), workout(24), workout(22)];
    expect(lastWorkout(history, NOW).id).toBe(24);
    expect(lastWorkout([], NOW)).toBeNull();
  });

  it('is nothing on the day of the workout itself, and there again the day after', () => {
    const history = [{ ...workout(28), startedAt: at(28, 7) }, workout(24)];
    expect(lastWorkout(history, NOW)).toBeNull();
    expect(lastWorkout(history, new Date(2026, 11, 29, 0, 5)).id).toBe(28);
  });
});

describe('workoutAsRoutine', () => {
  it('is a self-paced routine named after the kind of workout, with how many sets were done', () => {
    const { draft, routine, sets, leftOut } = workoutAsRoutine(workout(24, [bench, press]), { exerciseOf });

    expect(routine).toMatchObject({ name: 'Upper push', routineType: 'standard' });
    expect(routine.exercises.map((e) => [e.exerciseName, e.targetSetCount])).toEqual([['Bench Press', 2], ['Overhead Press', 1]]);
    expect(sets).toBe(3); // the warm-up isn't one
    expect(draft.name).toBe('Upper push');
    expect(leftOut).toEqual([]);
  });

  it('has a name of its own when the exercises say nothing, so Start never asks for one', () => {
    const { draft, routine } = workoutAsRoutine(workout(24, [own]), { exerciseOf });
    expect([draft.name, routine.name]).toEqual(['My workout', 'My workout']);
  });

  it('is nothing when none of it is in the library any more', () => {
    expect(workoutAsRoutine(workout(24, [{ ...bench, exerciseId: 99 }]), { exerciseOf })).toBeNull();
  });
});

describe('workoutWhen', () => {
  it.each([
    [at(27), 'Your workout yesterday'],
    [at(24), 'Your workout on Thursday'],
    [at(22), 'Your workout on Tuesday'],
    // A week ago today is a date, or it would read as today's own weekday.
    [at(21), 'Your workout on Dec 21'],
    [new Date(2025, 10, 3, 12).toISOString(), 'Your workout on Nov 3, 2025'],
  ])('%s', (startedAt, words) => {
    expect(workoutWhen(startedAt, NOW)).toBe(words);
  });
});
