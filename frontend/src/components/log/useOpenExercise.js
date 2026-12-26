import { useCallback } from 'react';
import { useExerciseScreen } from './useExerciseScreen';

// What a tap on the bar at the bottom does (layout/RoutineBar.jsx, layout/WorkoutBar.jsx): opens that exercise
// from any tab, or, already on it, goes back up to its top. `step` is a routine's: it takes the place of the
// exercise on screen, so Back leaves the routine rather than walking back through its steps.
export function useOpenExercise({ step = false } = {}) {
  const { exerciseId, openExercise, switchExercise } = useExerciseScreen();
  return useCallback(
    (id) => {
      if (String(exerciseId) === String(id)) {
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
      } else if (step && exerciseId != null) switchExercise(id);
      else openExercise(id);
    },
    [step, exerciseId, openExercise, switchExercise],
  );
}
