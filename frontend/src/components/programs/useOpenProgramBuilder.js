import { useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { isProgramDraftDirty } from './programDraft';
import { useDoingIt } from '../routines/useDoingIt';
import { programBuilderPath } from './programRoutes';

// Opening the program builder, the one way, as useOpenBuilder.js does for a routine: there is one draft for each
// person, so opening it for another program while changes wait asks before they are lost.
export function useOpenProgramBuilder(programs) {
  const navigate = useNavigate();
  const { programDraft, setProgramDraft, clearProgramDraft } = useAppState();
  const { openConfirm, showToast } = useUI();
  const doingIt = useDoingIt();
  const unsaved = isProgramDraftDirty(programDraft) ? programDraft : null;
  const unsavedName = unsaved ? unsaved.name.trim() || programs.find((p) => p.id === unsaved.programId)?.name || null : null;

  // `draft`: gives the draft it opens with, for something put in it on the way (AddToProgramSheet.jsx), at the end of the
  // week at `into`, which it then opens at.
  function openProgramBuilder(programId, draft = null, into = 0) {
    const workouts = programs.find((p) => p.id === programId)?.workouts ?? [];
    const doing = doingIt(workouts.map((w) => w.routineId), 'change the program');
    if (doing) {
      showToast(doing);
      return;
    }
    const go = () => {
      const made = draft?.();
      if (made) setProgramDraft(made);
      navigate(programBuilderPath(programId), made && { state: { added: { weekKey: made.weeks[into].key, rowKey: made.weeks[into].rows.slice(-1)[0]?.key } } });
    };
    if (!unsaved || (programId != null && unsaved.programId === programId)) go();
    else discardUnsavedProgram(go);
  }

  function discardUnsavedProgram(then) {
    openConfirm(
      `Your unsaved changes${unsavedName ? ` to ${unsavedName}` : ''} will be lost.`,
      () => {
        clearProgramDraft();
        then?.();
      },
      { title: 'Discard changes?', confirmLabel: 'Discard' },
    );
  }

  return { openProgramBuilder, discardUnsavedProgram, unsavedProgram: unsaved, unsavedProgramName: unsavedName };
}
