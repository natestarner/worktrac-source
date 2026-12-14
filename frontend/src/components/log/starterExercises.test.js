import { describe, expect, it } from 'vitest';
import { starterExercises } from './starterExercises';

const LIBRARY = [
  { id: 1, name: 'Push-up', isGlobal: true, imageKey: 'push-up' },
  { id: 3, name: 'Air Squat', isGlobal: true, imageKey: 'air-squat' },
  { id: 4, name: 'Plank', isGlobal: true, imageKey: 'plank' },
  { id: 5, name: 'Barbell Bench Press', isGlobal: true, imageKey: 'barbell-bench-press' },
  { id: 6, name: 'Dumbbell Row', isGlobal: true, imageKey: 'dumbbell-row' },
  { id: 9, name: 'Zercher Squat', isGlobal: true, imageKey: 'zercher-squat' },
];

describe('starterExercises', () => {
  it('returns the five library exercises in the fixed order, and nothing else', () => {
    expect(starterExercises(LIBRARY).map((ex) => ex.name)).toEqual([
      'Push-up',
      'Air Squat',
      'Plank',
      'Dumbbell Row',
      'Barbell Bench Press',
    ]);
  });

  it('skips a name the catalog does not have', () => {
    const withoutPlank = LIBRARY.filter((ex) => ex.name !== 'Plank');
    expect(starterExercises(withoutPlank).map((ex) => ex.name)).toEqual([
      'Push-up',
      'Air Squat',
      'Dumbbell Row',
      'Barbell Bench Press',
    ]);
  });

  it('prefers a household exercise of the same name, whichever row is listed first', () => {
    const own = { id: 40, name: 'Push-up', isGlobal: false, imageKey: null, createdByYou: true };
    for (const catalog of [[...LIBRARY, own], [own, ...LIBRARY]]) {
      const pushUp = starterExercises(catalog).find((ex) => ex.name.toLowerCase() === 'push-up');
      expect(pushUp.id).toBe(40);
      expect(starterExercises(catalog)).toHaveLength(5);
    }
  });

  it('matches names regardless of case', () => {
    const catalog = [{ id: 7, name: 'push-up', isGlobal: true }];
    expect(starterExercises(catalog)).toEqual([catalog[0]]);
  });

  it('answers nothing for an empty or missing catalog', () => {
    expect(starterExercises([])).toEqual([]);
    expect(starterExercises(null)).toEqual([]);
    expect(starterExercises(undefined)).toEqual([]);
  });
});
