import { removeRoutine } from '../../api/routines';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useRoutines } from '../../hooks/useRoutines';

// Deleting a routine: the question, the write, the message. The one way, for the Routines list and for a
// routine's own page (both through useRoutineMenu). `onDeleted` runs once it is gone and before the list
// is read again, so a page about it can leave first.
//
// The server's own words are shown when it refuses: every refusal here is written for a person.
export function useDeleteRoutine({ onDeleted } = {}) {
  const { activePersonId, routineDraft, clearRoutineDraft } = useAppState();
  const { openConfirm, showToast } = useUI();
  const { refetch } = useRoutines(activePersonId);
  const { run } = useGatedMutation();

  const handleDelete = run(
    async (routine) => {
      await removeRoutine(activePersonId, routine.id);
      // Unsaved changes to a routine that no longer exists have nowhere to go.
      if (routineDraft?.routineId === routine.id) clearRoutineDraft();
      onDeleted?.();
      refetch();
      // Said out loud, as Copy to... already is (1.5 test pass: delete and save were silent).
      showToast('Routine deleted');
    },
    {
      offlineMessage: 'Deleting a routine needs a connection.',
      errorMessage: "Couldn't delete that routine.",
      showServerMessage: true,
    },
  );

  return function confirmDelete(routine) {
    openConfirm("This routine will be permanently deleted. This can't be undone.", () => handleDelete(routine), {
      title: `Delete "${routine.name}"?`,
    });
  };
}
