import { useState } from 'react';
import { removeRoutine } from '../../api/routines';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { namesText } from '../../utils/groupRun';
import { planOf } from '../../utils/programPlan';
import { placeText } from '../../utils/programWords';
import MenuRow from '../programs/MenuRow';
import { useOpenProgram } from '../programs/programRoutes';
import Modal from '../shared/Modal';
import { useDoingIt } from './useDoingIt';

// Deleting a routine: the question, the write, the message. The one way, for the Routines list and for a
// routine's own page (both through useRoutineMenu). `onDeleted` runs once it is gone and before the list
// is read again, so a page about it can leave first.
//
// A routine in a program can't be deleted (Nate, 2026-12-28), and it says so in place of the question, with each
// program a tap away. That goes by this person's own list, the one this device keeps current. A program of somebody
// else's, or one made since, is the server's refusal, shown in the same sheet: every refusal here is written for a
// person.
//
// Render `deleteSheet` once. `from` names the screen for the program's back link (useOpenProgram).
export function useDeleteRoutine({ from, onDeleted } = {}) {
  const { activePersonId, routineDraft, clearRoutineDraft } = useAppState();
  const { openConfirm, showToast } = useUI();
  const { refetch, everyRoutine } = useRoutines(activePersonId);
  const { programs, active, refetch: refetchPrograms } = usePrograms(activePersonId);
  const openProgram = useOpenProgram(from);
  const doingIt = useDoingIt();
  const { run } = useGatedMutation();
  const [kept, setKept] = useState(null); // { routine, message }: not deleted, and the server's words if it said so

  const programsWith = (routine) => programs.filter((p) => p.workouts.some((w) => w.routineId === routine.id));

  function keep(routine, message = null) {
    setKept({ routine, message });
    refetchPrograms(); // changed on another device a moment ago: the next tap knows
  }

  const handleDelete = (routine) =>
    run(
      async () => {
        await removeRoutine(activePersonId, routine.id);
        // Unsaved changes to a routine that no longer exists have nowhere to go.
        if (routineDraft?.routineId === routine.id && !routineDraft.forProgram) clearRoutineDraft();
        onDeleted?.();
        refetch();
        // Said out loud, as Copy to... already is (1.5 test pass: delete and save were silent).
        showToast('Routine deleted');
      },
      {
        offlineMessage: 'Deleting a routine needs a connection.',
        errorMessage: "Couldn't delete that routine.",
        showServerMessage: true,
        onError: (message, error) => {
          // After the question has closed: a dialog that closes takes the focus back with it.
          if (error?.status === 409) setTimeout(() => keep(routine, message));
          else showToast(message, { tone: 'error' });
        },
      },
    )();

  function confirmDelete(routine) {
    if (programsWith(routine).length > 0) {
      keep(routine);
      return;
    }
    const doing = doingIt([routine.id], 'delete it');
    if (doing) {
      keep(routine, doing);
      return;
    }
    const question = routine.family
      ? "It goes from everyone's list, and this can't be undone. Workouts already done are kept."
      : "This routine will be permanently deleted. This can't be undone.";
    // Its card says "Also in Winter Strong", and the program's own copy isn't touched (RTN-F8).
    const copies = new Set(everyRoutine.filter((r) => r.listedRoutineId === routine.id).map((r) => r.programId));
    const inThem = programs.filter((p) => copies.has(p.id)).map((p) => p.name);
    const stays = inThem.length === 0 ? '' : ` ${namesText(inThem)} ${inThem.length === 1 ? 'keeps its' : 'keep their'} own copy.`;
    openConfirm(question + stays, () => handleDelete(routine), {
      title: `Delete "${routine.name}"?`,
    });
  }

  const holding = kept ? programsWith(kept.routine) : [];
  const deleteSheet = kept && (
    <Modal title={`Can't delete "${kept.routine.name}"`} onClose={() => setKept(null)} align="bottom" width={480}>
      <p className="program-sheet-sub">{kept.message ?? whyKept(holding.length)}</p>
      {holding.length > 0 && (
        <div className="routine-menu" role="group" aria-label={`Programs with ${kept.routine.name}`}>
          {holding.map((program) => (
            <MenuRow
              key={program.id}
              label={program.name}
              hint={placeText(program, planOf(program), program === active)}
              opens
              onClick={() => {
                setKept(null);
                openProgram(program.id);
              }}
            />
          ))}
        </div>
      )}
    </Modal>
  );

  return { confirmDelete, deleteSheet };
}

function whyKept(count) {
  if (count === 0) return "It isn't in a program any more, so you can delete it now."; // the refresh behind this sheet
  return count > 1
    ? "It's in these programs. Take it out of them first, then you can delete it."
    : "It's in this program. Take it out of the program first, then you can delete it.";
}
