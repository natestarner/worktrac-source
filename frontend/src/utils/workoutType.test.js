import { describe, expect, it } from 'vitest';
import { WORKOUT_TYPES, isWorkoutType, orderedTags, routineTags, sameTag, suggestedType } from './workoutType';

// Real library exercises, with the muscles the catalog gives them.
const CATALOG = [
  ['Barbell Bench Press', 'chest'],
  ['Barbell Overhead Press', 'shoulders'],
  ['Tricep Dip', 'triceps'],
  ['Dumbbell Lateral Raise', 'shoulders'],
  ['Pull-up', 'lats'],
  ['Barbell Row', 'upper_back'],
  ['Barbell Bicep Curl', 'biceps'],
  ['Barbell Deadlift', 'hamstrings'],
  ['Barbell Back Squat', 'quads'],
  ['Leg Press', 'quads'],
  ['Standing Calf Raise', 'calves'],
  ['Plank', 'abs'],
  ['Dead Bug', 'abs'],
  ['Russian Twist', 'obliques'],
  ['Jumping Jack', 'cardio'],
  ['High Knees', 'cardio'],
  ['Burpee', 'full_body'],
  ['Mountain Climber', 'abs'],
  ['Run', 'calves', { distanceStyle: 'pace' }],
  ['Jump Rope', 'calves'],
  ['Pigeon Stretch', 'glutes', { countsTowardMuscles: false }],
  ['Cat-Cow', 'lower_back', { countsTowardMuscles: false }],
  ['Zorp Sled', null],
].map(([name, muscle, more], id) => [id, { id, name, primaryMuscles: muscle ? [muscle] : [], ...more }]);
const byId = new Map(CATALOG);
const exerciseOf = (id) => byId.get(id);
const step = (name, more) => ({ exerciseId: CATALOG.find(([, e]) => e.name === name)[0], ...more });
const suggest = (names, routine = {}, each = {}) =>
  suggestedType({ exercises: names.map((name) => step(name, each)), ...routine }, exerciseOf);

describe('suggestedType', () => {
  it.each([
    ['Upper push', ['Barbell Bench Press', 'Barbell Overhead Press', 'Tricep Dip', 'Dumbbell Lateral Raise']],
    ['Upper pull', ['Pull-up', 'Barbell Row', 'Barbell Bicep Curl', 'Barbell Deadlift']],
    ['Upper body', ['Barbell Bench Press', 'Barbell Row', 'Barbell Bicep Curl', 'Tricep Dip']],
    ['Lower body', ['Barbell Back Squat', 'Barbell Deadlift', 'Leg Press', 'Standing Calf Raise', 'Plank']],
    ['Full body', ['Barbell Back Squat', 'Barbell Bench Press', 'Barbell Row', 'Plank']],
    ['Core', ['Plank', 'Dead Bug', 'Russian Twist']],
    ['Cardio', ['Run']],
    ['Cardio', ['Jump Rope']],
    ['Mobility', ['Pigeon Stretch', 'Cat-Cow']],
  ])('%s', (type, names) => {
    expect(suggest(names)).toBe(type);
  });

  it('says nothing rather than guess: no exercises, no muscles listed, or none it knows', () => {
    expect(suggest([])).toBeNull();
    expect(suggest(['Zorp Sled'])).toBeNull();
    expect(suggestedType({ exercises: [{ exerciseId: 999 }] }, exerciseOf)).toBeNull();
    expect(suggestedType(null, exerciseOf)).toBeNull();
  });

  it('says HIIT only for short timed bursts of fast moves', () => {
    const fast = ['Jumping Jack', 'High Knees', 'Burpee', 'Mountain Climber'];
    const bursts = { stepMode: 'countdown', durationSeconds: 40, restAfterSeconds: 20 };
    expect(suggest(fast, { routineType: 'timed' }, bursts)).toBe('HIIT');
    expect(suggest(fast, { routineType: 'timed' }, { ...bursts, durationSeconds: 300 })).not.toBe('HIIT');
    // The times of a routine that isn't timed are kept, hidden, and mean nothing.
    expect(suggest(fast, {}, bursts)).not.toBe('HIIT');
    expect(suggest(['Barbell Bench Press', 'Barbell Row', 'Leg Press'], { routineType: 'timed' }, bursts)).toBe('Full body');
  });

  it.each(['timed', 'standard'])('reads the Workout part of a %s routine, and all of it when there is no Workout part', (routineType) => {
    const exercises = [
      step('Pigeon Stretch', { section: 'warmup' }),
      step('Cat-Cow', { section: 'warmup' }),
      step('Barbell Bench Press', { section: 'main' }),
      step('Tricep Dip', { section: 'main' }),
    ];
    expect(suggestedType({ routineType, exercises }, exerciseOf)).toBe('Upper push');
    expect(suggestedType({ routineType, exercises: exercises.slice(0, 2) }, exerciseOf)).toBe('Mobility');
  });

  it('counts an exercise once, and reads the step as it is written, whatever somebody does instead', () => {
    const squat = step('Barbell Back Squat');
    const chosen = { ...squat, written: step('Barbell Bench Press') };
    expect(suggestedType({ exercises: [chosen, step('Tricep Dip')] }, exerciseOf)).toBe('Upper push');
    expect(suggest(['Plank', 'Plank', 'Plank', 'Plank', 'Barbell Bench Press', 'Barbell Row'])).toBe('Upper body');
  });

  it("reads the builder's draft like the routine it becomes", () => {
    const rows = [step('Barbell Bench Press'), step('Tricep Dip')];
    expect(suggestedType({ timed: false, rows }, exerciseOf)).toBe('Upper push');
  });
});

describe('the order tags are listed in', () => {
  it("is the suggestion, Huddle's types in their own order, then the household's A to Z", () => {
    const tags = ['Week 10', 'mobility', 'Hotel', 'Week 2', 'hiit'];
    expect(orderedTags({ tags }, 'Mobility')).toEqual(['Mobility', 'HIIT', 'Hotel', 'Week 2', 'Week 10']);
    expect(orderedTags({ tags, suggestedTagOff: true }, 'Core')).toEqual(['HIIT', 'Mobility', 'Hotel', 'Week 2', 'Week 10']);
  });

  it('is only the suggestion for a routine read before tags existed, and nothing for one with neither', () => {
    expect(routineTags({ exercises: [step('Plank')] }, exerciseOf)).toEqual(['Core']);
    expect(routineTags({ exercises: [] }, exerciseOf)).toEqual([]);
    expect(routineTags(null, exerciseOf)).toEqual([]);
  });

  it('two names are one tag in any case', () => {
    expect(sameTag(' leg DAY', 'Leg day')).toBe(true);
    expect(isWorkoutType('hiit')).toBe(true);
    expect(isWorkoutType('Hotel')).toBe(false);
    expect(new Set(WORKOUT_TYPES.map((t) => t.code)).size).toBe(9);
  });
});
