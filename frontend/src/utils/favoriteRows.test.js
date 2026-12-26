import { describe, expect, it } from 'vitest';
import { withFavorite } from './favoriteRows';

const bench = { id: 1, name: 'Bench Press', tags: [{ id: 3, name: 'Push' }], isFavorite: false };

describe('withFavorite', () => {
  it('stars a row in place and keeps the rest of it', () => {
    expect(withFavorite([bench], bench, true)).toEqual([{ ...bench, isFavorite: true, onlyInRoutines: false }]);
  });

  it('adds an exercise that is not on the list yet, as one opened from a routine is not', () => {
    const rows = withFavorite([bench], { id: 2, name: 'Plank', imageKey: 'plank' }, true);
    expect(rows[1]).toEqual({ id: 2, name: 'Plank', imageKey: 'plank', tags: [], isFavorite: true });
  });

  it('never adds a row to take a star off, and never builds a list this device does not hold', () => {
    const rows = [bench];
    expect(withFavorite(rows, { id: 2, name: 'Plank' }, false)).toBe(rows);
    expect(withFavorite(undefined, bench, true)).toBeUndefined();
  });
});
