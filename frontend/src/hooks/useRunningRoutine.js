import { useAppState } from '../context/AppStateContext';
import { progressOfRun } from '../utils/routineProgress';
import { routineAsDone } from '../utils/stepAlternatives';
import { useExercises } from './useExercises';
import { useHistory } from './useHistory';
import { useLiveSession } from './useLiveSession';
import { useRoutines } from './useRoutines';
import { useSessionEntries } from './useSessionEntries';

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
  const { routines } = useRoutines(personId);
  const { exercises: catalog } = useExercises();
  const { session } = useLiveSession(personId);
  const { history } = useHistory(personId, { fetch: false });
  const serverEntries = session?.id ? (history.find((s) => s.id === session.id)?.entries ?? []) : [];
  const sessionEntries = useSessionEntries({ personId, serverEntries, exercises: catalog, liveOnly: true });

  const routine = activeRoutineId != null ? routineAsDone(routines.find((r) => r.id === activeRoutineId), place.routineSwaps) : null;
  if (!routine) return null;
  return {
    routine,
    index: routineIndex,
    progress: progressOfRun(routine, place, sessionEntries),
    catalog,
  };
}
