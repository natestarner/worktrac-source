import { useAppState } from '../context/AppStateContext';
import { progressOfRun } from '../utils/routineProgress';
import { routineAsDone } from '../utils/stepAlternatives';
import { routineForSlot } from '../utils/programNumbers';
import { useExercises } from './useExercises';
import { usePrograms } from './usePrograms';
import { useRoutines } from './useRoutines';

// The active person's running self-paced routine, or null when none is running: the routine, the step
// it is on and its progress. For the session bar, which is on every tab while LogTab is not, so it
// cannot borrow LogTab's progress; this derives it through the same helper from the same inputs
// (routineProgress.js#progressOfRun), read from the caches only.
//
// The bar draws the routine from it (layout/RoutineBar.jsx), and its End workout asks the same
// question as the routine card's Finish / End routine (Nate, 2026-12-06: ending a routine always
// looks the same).
export function useRunningRoutine(personId) {
  const place = useAppState();
  const { activeRoutineId, routineIndex } = place;
  const { everyRoutine } = useRoutines(personId);
  const { programs } = usePrograms(personId);
  const { exercises: catalog } = useExercises();
  const routine = activeRoutineId != null ? routineAsDone(routineForSlot(everyRoutine.find((r) => r.id === activeRoutineId), place.routineRun?.program, programs), place.routineSwaps) : null;
  if (!routine) return null;
  return {
    routine,
    index: routineIndex,
    progress: progressOfRun(routine, place),
    catalog,
  };
}
