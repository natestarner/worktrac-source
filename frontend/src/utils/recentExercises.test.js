import { describe, expect, it } from 'vitest';
import { recentExerciseIds } from './recentExercises';

const set = { weight: 100, reps: 5 };

describe('recentExerciseIds', () => {
  it('lists each exercise once, newest workout first', () => {
    const history = [
      { id: 3, entries: [{ exerciseId: 5, sets: [set] }, { exerciseId: 2, sets: [set] }] },
      { id: 2, entries: [{ exerciseId: 2, sets: [set] }, { exerciseId: 9, sets: [set] }] },
      { id: 1, entries: [{ exerciseId: 1, sets: [set] }] },
    ];
    expect(recentExerciseIds(history)).toEqual([5, 2, 9, 1]);
  });

  it('skips an entry with no sets, and copes with no History at all', () => {
    expect(recentExerciseIds([{ id: 1, entries: [{ exerciseId: 4, sets: [] }, { exerciseId: 6, sets: [set] }] }])).toEqual([6]);
    expect(recentExerciseIds(undefined)).toEqual([]);
    expect(recentExerciseIds([{ id: 1 }])).toEqual([]);
  });
});
