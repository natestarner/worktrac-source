import { useMemo } from 'react';
import { distanceStyleOf } from '../utils/distance';
import { useExercises } from './useExercises';

const NONE = new Map();

// Which exercises take a distance, and how each says its pace: Map of exercise id to 'pace', 'speed' or
// 'split' (utils/distance.js). From the catalog, because a set or a History entry carries only the
// exercise's id. One map for as long as the catalog stands, so a memoized row can take it as a prop.
export function useDistanceStyles() {
  const { exercises } = useExercises();
  return useMemo(() => {
    const styles = exercises.map((e) => [e.id, distanceStyleOf(e)]).filter(([, style]) => style);
    return styles.length ? new Map(styles) : NONE;
  }, [exercises]);
}
