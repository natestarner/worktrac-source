import { useAppState } from '../context/AppStateContext';
import { routineProgress, routineQuestion } from '../utils/routineProgress';
import { useExercises } from './useExercises';
import { useHistory } from './useHistory';
import { useLiveSession } from './useLiveSession';
import { useRoutines } from './useRoutines';
import { useSessionEntries } from './useSessionEntries';

// The routine question for the active person's running routine, or null when none is running --
// for the session bar, whose End workout during a routine asks the same question as the routine
// card's Finish / End routine (Nate, 2026-12-06: ending a routine always looks the same). The bar
// is on every tab and LogTab is not, so the bar cannot borrow LogTab's progress; this derives it
// the same way, from the same inputs (utils/routineProgress.js), read from the caches only.
export function useRoutineQuestion(personId) {
  const { activeRoutineId, routineIndex, routineLoggedSteps } = useAppState();
  const { routines } = useRoutines(personId);
  const { exercises: catalog } = useExercises();
  const { session } = useLiveSession(personId);
  const { history } = useHistory(personId, { fetch: false });
  const serverEntries = session?.id ? (history.find((s) => s.id === session.id)?.entries ?? []) : [];
  const sessionEntries = useSessionEntries({ personId, serverEntries, exercises: catalog });

  const routine = activeRoutineId != null ? routines.find((r) => r.id === activeRoutineId) : null;
  if (!routine) return null;
  const progress = routineProgress(
    routine.exercises,
    routineIndex,
    routineLoggedSteps,
    new Set(sessionEntries.filter((entry) => entry.sets.length > 0).map((entry) => entry.exerciseId)),
  );
  return routineQuestion(routine, progress);
}
