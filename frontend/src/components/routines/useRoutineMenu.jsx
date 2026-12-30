import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { stopSharingRoutine } from '../../api/shared';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useRoutines } from '../../hooks/useRoutines';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import CoverSheet from '../covers/CoverSheet';
import CopyRoutineModal from './CopyRoutineModal';
import { RoutineExploreCard } from './ExploreCard';
import RoutineMenuSheet from './RoutineMenuSheet';
import ShareSheet from './ShareSheet';
import { routineReportPath, sharedRoutinePath } from './routineRoutes';
import { useDeleteRoutine } from './useDeleteRoutine';

// A routine's ⋯ menu and everything it opens, for the cards on the Routines tab and for the routine's own
// page (Nate, 2026-12-28: Delete was only on the list). One menu, so the two can't drift apart.
//
// `openBuilder` and `exerciseById` are the screen's own, `onDeleted` where it goes once the routine is gone.
// `from` names the screen, for the back link of a program opened from here. Render `sheets` once; `openShare` is the page's Share button, which opens the menu's own sheet.
export function useRoutineMenu({ openBuilder, exerciseById, from, onDeleted }) {
  const navigate = useNavigate();
  const { activePersonId } = useAppState();
  const { account } = useAuth();
  const { showToast } = useUI();
  const { refetch } = useRoutines(activePersonId);
  const { run } = useGatedMutation();
  const { confirmDelete, deleteSheet } = useDeleteRoutine({ from, onDeleted });
  const [menuRoutine, setMenuRoutine] = useState(null); // the routine whose ⋯ is open
  const [shareFor, setShareFor] = useState(null); // the routine whose share sheet is open
  const [copyRoutine, setCopyRoutine] = useState(null); // the routine being copied
  const [coverFor, setCoverFor] = useState(null); // the routine whose cover photo is being chosen

  // The menu is about one person's routine: another person's screen never keeps it open.
  useEffect(() => {
    setMenuRoutine(null);
  }, [activePersonId]);

  // Stop sharing from the menu (the share sheet has its own): the link goes off at once, and a second
  // Share makes a new one.
  const handleStopSharing = run(
    async (routine) => {
      await stopSharingRoutine(activePersonId, routine.id);
      refetch();
      showToast('Link turned off');
    },
    {
      offlineMessage: 'Stopping sharing needs a connection.',
      errorMessage: "Couldn't stop sharing. Try again.",
      showServerMessage: true,
    },
  );

  const sheets = (
    <>
      {menuRoutine && (
        <RoutineMenuSheet
          routine={menuRoutine}
          personId={activePersonId}
          familyAccess={hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES)}
          onClose={() => setMenuRoutine(null)}
          onCopy={setCopyRoutine}
          onEdit={(r) => openBuilder(r.id)}
          onReport={(r) => navigate(routineReportPath(r.id))}
          onDelete={confirmDelete}
          onSeeOriginal={(r) => navigate(sharedRoutinePath(r.sourceShareCode))}
          onShare={setShareFor}
          onStopSharing={handleStopSharing}
          onCover={setCoverFor}
        />
      )}
      {coverFor && (
        <CoverSheet
          kind="routines"
          id={coverFor.id}
          personId={activePersonId}
          cover={coverFor.cover}
          card={(photo) => <RoutineExploreCard routine={coverFor} exerciseById={exerciseById} photo={photo} />}
          onClose={() => setCoverFor(null)}
        />
      )}
      {shareFor && (
        <ShareSheet
          routine={shareFor}
          personId={activePersonId}
          onClose={(how) => {
            setShareFor(null);
            if (how === 'stopped') showToast('Link turned off');
          }}
        />
      )}
      {copyRoutine && (
        <CopyRoutineModal routine={copyRoutine} personId={activePersonId} onClose={() => setCopyRoutine(null)} />
      )}
      {deleteSheet}
    </>
  );

  return { openMenu: setMenuRoutine, openShare: setShareFor, sheets };
}
