import { useMemo } from 'react';
import { useGallery } from '../../hooks/useGallery';
import { lastWorkout, workoutAsRoutine } from '../routines/lastWorkout';

// What the shelf holds. Explore's from the gallery and the workout from History, both as this device has them, so
// it reads the same with no connection; with neither, `empty`, and the page keeps its one line. `pending` only
// while the gallery is on its way for the first time.
export function useReadyMade({ enabled, history, catalog }) {
  const { creator, routines, loading } = useGallery(enabled);
  const again = useMemo(() => {
    const session = enabled ? lastWorkout(history) : null;
    if (!session) return null;
    const byId = new Map(catalog.map((e) => [e.id, e]));
    const made = workoutAsRoutine(session, { exerciseOf: (id) => byId.get(id) });
    return made && { ...made, session, exercises: made.routine.exercises.map((step) => byId.get(step.exerciseId)) };
  }, [enabled, history, catalog]);
  const readyMade = creator ? routines : [];
  const pending = loading && !again;
  return { again, readyMade, pending, empty: !again && readyMade.length === 0 && !pending };
}
