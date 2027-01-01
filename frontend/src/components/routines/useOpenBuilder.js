import { useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { isDraftDirty } from './routineDraft';
import { NEW_ROUTINE_PATH, editRoutinePath } from './routineRoutes';
import { useDoingIt } from './useDoingIt';

// Opening the builder, from the Routines list (New routine, ⋯ Edit) and from a routine's page (Edit,
// Your targets), the one way. Opening it for one routine while there are unsaved changes to ANOTHER
// would lose them (one draft per person), so that asks first. Edit on the same routine just carries on
// with its draft; New routine over an unsaved new one asks too (lower test pass, Dec 4: it quietly
// reopened a days-old draft). Cancel keeps it, and the Unsaved changes card is how to continue it.
export function useOpenBuilder(routines) {
  const navigate = useNavigate();
  const { routineDraft, setRoutineDraft, clearRoutineDraft } = useAppState();
  const { openConfirm, showToast } = useUI();
  const doingIt = useDoingIt();
  const unsaved = isDraftDirty(routineDraft) ? routineDraft : null;
  const unsavedName = unsaved ? draftName(unsaved, routines ?? []) : null;
  const discardMessage = `Your unsaved changes${unsavedName ? ` to ${unsavedName}` : ''} will be lost.`;

  // `options` are navigate's, for the program builder, which is come back to; `onGo` runs only once it opens. One
  // changed for that program (`fromProgram.forProgram`) is another draft than the same routine's own.
  function openBuilder(routineId, options, onGo) {
    const forProgram = options?.state?.fromProgram?.forProgram === true;
    // Not for their own targets on a routine somebody else manages, which the server takes at any time, nor for one
    // changed in a program's draft, where the program's own Save asks.
    const theirOwnCopy = forProgram || routines?.find((r) => r.id === routineId)?.editable === false;
    const doing = routineId != null && !theirOwnCopy && doingIt([routineId], 'change it');
    if (doing) {
      showToast(doing);
      return;
    }
    const go = () => {
      onGo?.();
      navigate(routineId == null ? NEW_ROUTINE_PATH : editRoutinePath(routineId), options);
    };
    if (routineId != null && unsaved?.routineId === routineId && (unsaved.forProgram === true) === forProgram) go();
    else
      overUnsaved(() => {
        if (unsaved) clearRoutineDraft();
        go();
      });
  }

  // A new routine that already has something in it: a workout being saved as one (useSaveAsRoutine).
  function openDraft(draft) {
    overUnsaved(() => {
      setRoutineDraft(draft);
      navigate(NEW_ROUTINE_PATH);
    });
  }

  function overUnsaved(go) {
    if (unsaved) openConfirm(discardMessage, go, { title: 'Discard changes?', confirmLabel: 'Discard' });
    else go();
  }

  return { openBuilder, openDraft, unsaved, unsavedName, discardMessage };
}

// What to call a draft on its card and in "Discard changes?": what was typed, else the routine's
// saved name; null for a new routine with no name yet.
export function draftName(draft, routines) {
  const typed = draft.name.trim();
  if (typed) return typed;
  const saved = draft.routineId == null ? null : routines.find((r) => r.id === draft.routineId);
  return saved?.name || null;
}
