import { useMemo } from 'react';
import { useExercises } from './useExercises';

// The exercise library by id, for a row that has only an exercise's id and name (a logged set's) and
// needs its picture. One the library doesn't have, or hasn't loaded, is just missing: pass
// `?? { id }` to ExerciseThumb, which draws the dumbbell.
export function useCatalogById() {
  const { exercises } = useExercises();
  return useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
}
