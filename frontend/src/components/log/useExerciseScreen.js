import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useGoBack } from '../../hooks/useGoBack';
import { LOG_PATH, exerciseIdFromPath, exercisePath } from './searchRoute';

// The Log tab's exercise screen, by URL. Which exercise is open is the route
// (/app/log/exercise/<id>), not app state, so Back and Forward are the browser's own and there is
// nothing to keep in step (Nate, 2026-11-29). Every way of opening, switching or closing an
// exercise goes through here.
//
// - openExercise: a new screen, so a new history entry.
// - switchExercise: the same screen showing another exercise -- a routine step, or a just-created
//   exercise getting its real id. It REPLACES the entry, so Back leaves a routine rather than
//   walking back through its steps (the pills are how you move between steps).
// - closeExercise: open the Log page ("← Log", finishing a routine, ending the workout). A plain
//   new screen, like any link: Back from it returns to the exercise, which is where you came from.
//   Off the exercise screen (ending a workout from another tab) it only makes the Log tab open on
//   the Log page next time, as the cleared selection used to.
// - leaveDeletedExercise: the exercise on screen no longer exists, so its screen is gone from under
//   you. Back to wherever you came from (useGoBack: the previous entry, or the Log page when there
//   is none), rather than opening the Log page on top of an address that now shows nothing.
export function useExerciseScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setLastLogPath } = useAppState();
  const exerciseId = exerciseIdFromPath(location.pathname);
  const goBack = useGoBack(LOG_PATH);

  const openExercise = useCallback((id) => navigate(exercisePath(id)), [navigate]);

  const switchExercise = useCallback((id) => navigate(exercisePath(id), { replace: true }), [navigate]);

  const closeExercise = useCallback(() => {
    if (exerciseId == null) setLastLogPath(LOG_PATH);
    else navigate(LOG_PATH);
  }, [exerciseId, navigate, setLastLogPath]);

  const leaveDeletedExercise = useCallback(() => {
    // Or the Log tab would keep opening on the exercise that is gone.
    setLastLogPath(LOG_PATH);
    goBack();
  }, [goBack, setLastLogPath]);

  return { exerciseId, openExercise, switchExercise, closeExercise, leaveDeletedExercise };
}
