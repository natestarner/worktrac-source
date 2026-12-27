import { useQueryClient } from '@tanstack/react-query';
import { saveTrainingDays, startProgram, stopProgram } from '../../api/programs';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { refreshProgramLists } from '../../hooks/usePrograms';
import { useUI } from '../../context/UIContext';
import { goToWeek, markSlot } from '../../lib/programEntries';
import { ENTRY } from '../../utils/programPlan';

// What somebody can do in a program, from its page or the Log card. Marking, skipping, undoing and going to a week
// are queued, the same in every condition (lib/programEntries.js). Starting one, stopping one and choosing
// training days need a connection: starting can share a program with the family, and stops another.
export function useProgramActions(personId, program) {
  const queryClient = useQueryClient();
  const { showToast } = useUI();
  const { run } = useGatedMutation({ showServerMessage: true });
  const ids = { personId, programId: program?.id };

  return {
    markDone: (slot) => markSlot(queryClient, { ...ids, slot, kind: ENTRY.DONE }),
    skip: (slot) => markSlot(queryClient, { ...ids, slot, kind: ENTRY.SKIPPED }),
    undo: (slot) => markSlot(queryClient, { ...ids, slot, kind: ENTRY.UNDONE }),
    goTo: ({ lap, week }) => goToWeek(queryClient, { ...ids, lap, week }),
    startOver: () => goToWeek(queryClient, { ...ids, lap: 1, week: 1 }),
    // Each answers true once saved, so a sheet stays open on a refusal.
    start: run(
      async (request) => {
        await startProgram(personId, program.id, request);
        await refreshProgramLists(queryClient);
        return true;
      },
      { offlineMessage: 'Starting a program needs a connection.', errorMessage: "Couldn't start that program. Try again." },
    ),
    setTrainingDays: run(
      async (days) => {
        await saveTrainingDays(personId, program.id, days || null);
        await refreshProgramLists(queryClient);
        return true;
      },
      { offlineMessage: 'Training days need a connection to save.', errorMessage: "Couldn't save those days. Try again." },
    ),
    stop: run(
      async (message) => {
        await stopProgram(personId, program.id);
        await refreshProgramLists(queryClient);
        if (message) showToast(message);
        return true;
      },
      { offlineMessage: 'Stopping a program needs a connection.', errorMessage: "Couldn't stop that program. Try again." },
    ),
  };
}
