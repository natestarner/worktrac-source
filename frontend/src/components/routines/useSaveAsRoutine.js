import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { useRoutines } from '../../hooks/useRoutines';
import { useOpenBuilder } from './useOpenBuilder';
import { draftFromWorkout } from './workoutDraft';

// "Save as a routine", from the end-workout card and from a workout in History: opens the builder with that workout
// in it. Nothing is saved until Save there, so this reads and writes only this device and is the same with no
// signal; the draft waits like any other ("Unsaved changes" on the Routines tab).
export function useSaveAsRoutine(personId) {
  const { showToast } = useUI();
  const { routines, everyRoutine } = useRoutines(personId);
  const { exercises } = useExercises();
  const { openDraft } = useOpenBuilder(everyRoutine);

  return function saveAsRoutine(entries) {
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const { draft, leftOut } = draftFromWorkout(entries, { exerciseOf: (id) => byId.get(id), routines });
    if (leftOut.length > 0) {
      const are = leftOut.length === 1 ? "isn't" : "aren't";
      showToast(`${leftOut.join(' and ')} ${are} in your library any more, so not in this routine.`);
    }
    if (draft.rows.length > 0) openDraft(draft);
  };
}
