import { useMemo } from 'react';
import { useGallery } from '../../hooks/useGallery';
import { programFromShared } from '../programs/sharedProgram';
import { lastWorkout, workoutAsRoutine } from '../routines/lastWorkout';

// The program for somebody new to this, second on the shelf (Nate, 2026-12-30): the quick workout leads. By name, as
// Explore knows it: with it not published, or programs off, the row is only the workouts.
export const FIRST_PROGRAM = 'Strong Start';

// What the shelf holds. Explore's from the gallery and the workout from History, both as this device has them, so
// it reads the same with no connection; with neither, `empty`, and the page keeps its one line. `pending` only
// while the gallery is on its way for the first time.
export function useReadyMade({ enabled, history, catalog }) {
  const { creator, routines, programs, loading } = useGallery(enabled);
  const again = useMemo(() => {
    const session = enabled ? lastWorkout(history) : null;
    if (!session) return null;
    const byId = new Map(catalog.map((e) => [e.id, e]));
    const made = workoutAsRoutine(session, { exerciseOf: (id) => byId.get(id) });
    return made && { ...made, session, exercises: made.routine.exercises.map((step) => byId.get(step.exerciseId)) };
  }, [enabled, history, catalog]);
  const readyMade = creator ? routines : [];
  const first = creator && programs?.find((p) => p.name === FIRST_PROGRAM);
  const program = useMemo(() => first && { code: first.code, opened: programFromShared(first) }, [first]);
  const pending = loading && !again;
  return { again, readyMade, program, pending, empty: !again && readyMade.length === 0 && !program && !pending };
}
