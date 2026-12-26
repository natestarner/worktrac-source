import { resolveExerciseId } from '../lib/exerciseIdMap';

// A person's exercise list with one exercise starred or not, for showing the star before the server
// answers. Add-or-patch: an exercise reached from a routine or from search is not on the list yet, and
// a star on it has to show offline too. A list this device doesn't hold stays not held (undefined):
// building one from a single row would pass for the person's whole list.
//
// Compared through the id map, never by raw id: the exercise may come from the catalog under its real id
// while this list still holds it under its temp one, and a plain comparison would add it twice.
export function withFavorite(rows, exercise, isFavorite) {
  if (rows === undefined) return undefined;
  const id = resolveExerciseId(exercise.id);
  const index = rows.findIndex((row) => row.id === exercise.id || resolveExerciseId(row.id) === id);
  if (index === -1) return isFavorite ? [...rows, { tags: [], ...exercise, isFavorite: true }] : rows;
  const next = rows.slice();
  next[index] = { ...rows[index], isFavorite, onlyInRoutines: false };
  return next;
}
