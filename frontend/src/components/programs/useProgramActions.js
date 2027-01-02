import { useQueryClient } from '@tanstack/react-query';
import { createProgram, deleteProgram, listPrograms, saveTrainingDays, startProgram, stopProgram, updateProgram } from '../../api/programs';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { holdProgram, refreshProgramLists, refreshWhatWasDone } from '../../hooks/usePrograms';
import { useUI } from '../../context/UIContext';
import { goToWeek, markSlot } from '../../lib/programEntries';
import { ENTRY, planOf } from '../../utils/programPlan';
import { useDoingIt } from '../routines/useDoingIt';
import { duplicateRequest, swapRequest } from './programDraft';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';

// What somebody can do in a program, from its page or the Log card. Marking, skipping, undoing and going to a week
// are queued, the same in every condition (lib/programEntries.js). Starting one, stopping one, choosing
// training days and changing the program itself need a connection: starting can share a program with the family,
// and stops another.
export function useProgramActions(personId, program) {
  const queryClient = useQueryClient();
  const { showToast, openConfirm } = useUI();
  const { run } = useGatedMutation({ showServerMessage: true });
  const ids = { personId, programId: program?.id };
  const somebodyElse = useSomebodyElse(personId);
  const goesBack = (verb) => (somebodyElse ? `${somebodyElse} ${verb === 'go' ? 'goes' : `${verb}s`}` : `You ${verb}`);
  const doingIt = useDoingIt();
  // Said and not done, while somebody is doing one of its routines.
  const beingDone = (todo) => {
    const doing = doingIt(program.workouts.map((w) => w.routineId), todo);
    if (doing) showToast(doing);
    return doing != null;
  };
  // From the week they go to on, what was done no longer counts. So that is asked first, wherever it is tapped (Nate,
  // 2027-01-01), and only where there is something to lose.
  const goBackTo = ({ lap, week, number }, { title, message, confirmLabel, then }) => {
    const go = () => {
      goToWeek(queryClient, { ...ids, lap, week });
      then?.();
    };
    if (planOf(program).weeks.some((w) => w.number >= number && w.done > 0)) openConfirm(`${message} Your workouts stay in History.`, go, { title, confirmLabel, destructive: false });
    else go();
  };

  return {
    refresh: () => refreshProgramLists(queryClient),
    markDone: (slot) => markSlot(queryClient, { ...ids, slot, kind: ENTRY.DONE }),
    skip: (slot) => markSlot(queryClient, { ...ids, slot, kind: ENTRY.SKIPPED }),
    undo: (slot) => markSlot(queryClient, { ...ids, slot, kind: ENTRY.UNDONE }),
    goTo: ({ lap, week, number }) =>
      goBackTo({ lap, week, number }, { title: `Go to week ${number}?`, message: `${goesBack('start')} again from week ${number}.`, confirmLabel: 'Go there' }),
    repeat: ({ lap, week, number }) =>
      goBackTo({ lap, week, number }, { title: `Repeat week ${number}?`, message: `Week ${number} starts again from workout 1.`, confirmLabel: 'Repeat' }),
    startOver: (then) => goBackTo({ lap: 1, week: 1, number: 1 }, { title: `Start ${program.name} over?`, message: `${goesBack('go')} back to week 1.`, confirmLabel: 'Start over', then }),
    // Each answers true once saved, so a sheet stays open on a refusal.
    start: run(
      async (request, message) => {
        await startProgram(personId, program.id, request);
        await refreshProgramLists(queryClient);
        showToast(message);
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
    // Another routine wherever this one comes up in the program, as it is now: a save sends the whole of it, and this
    // page can have been open since before somebody else's change (Duet, 2027-01-01, R01).
    swapEvery: run(
      async (slot, routine) => {
        if (beingDone('change the program')) return false;
        const { name, routineId } = slot.workout;
        const now = (await listPrograms(personId)).find((p) => p.id === program.id) ?? program;
        if (!now.workouts.some((w) => w.routineId === routineId)) {
          refreshProgramLists(queryClient);
          showToast(`${name} isn’t in ${now.name} any more`);
          return false;
        }
        const saved = await updateProgram(personId, program.id, swapRequest(now, routineId, routine));
        await holdProgram(queryClient, personId, saved);
        showToast(`${routine.name} is in ${now.name} now`);
        return true;
      },
      { offlineMessage: 'Changing a program needs a connection.', errorMessage: "Couldn't change that program. Try again." },
    ),
    // Answers with the new one.
    duplicate: run(
      async (programs) => {
        const made = await createProgram(personId, duplicateRequest(program, programs));
        await holdProgram(queryClient, personId, made);
        showToast(`${made.name} is on your list`);
        return made;
      },
      { offlineMessage: 'Duplicating a program needs a connection.', errorMessage: "Couldn't duplicate that program. Try again." },
    ),
    remove: run(
      async () => {
        if (beingDone('delete the program')) return false;
        await deleteProgram(personId, program.id);
        refreshWhatWasDone(queryClient);
        showToast('Program deleted');
        return true;
      },
      { offlineMessage: 'Deleting a program needs a connection.', errorMessage: "Couldn't delete that program. Try again." },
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
