import { useQueryClient } from '@tanstack/react-query';
import { updateRoutine } from '../../api/routines';
import { useAuth } from '../../context/AuthContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { accountVocab } from '../../utils/accountVocab';
import { canShareWithFamily } from '../../utils/familyRoutines';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { draftFromRoutine, routineRequest, setDraftFamily } from './routineDraft';

// One line on the page of a routine just added from Explore or a link: "Doing it together?", with one tap to put it on
// everyone's list and Undo beside it after (Nate, 2026-12-29: "This feels great"). Only right after adding; later it
// is the Family switch in Edit, whose rule and save these are. Turned on, it is Maya's routine on everyone's list, not
// a copy each, so a change she makes reaches them all.
export default function ShareAfterAdding({ routine, personId, exerciseById }) {
  const queryClient = useQueryClient();
  const { account, people } = useAuth();
  const { pending, run } = useGatedMutation({ showServerMessage: true });
  if (routine.editable === false || !canShareWithFamily(account, people)) return null;

  const shared = routine.family === true;
  const { group } = accountVocab(account?.vocab);
  const setShared = run(
    async (family) => {
      const draft = setDraftFamily(draftFromRoutine(routine), family);
      await updateRoutine(personId, routine.id, routineRequest(draft, account?.defaultUnit, (id) => exerciseById.get(id)));
      await refreshRoutineLists(queryClient);
    },
    { offlineMessage: 'Sharing a routine needs a connection.', errorMessage: "Couldn't change that. Try again." },
  );
  return (
    <div className="routine-page-together">
      <span role="status">{shared ? 'On everyone’s list' : 'Doing it together?'}</span>
      <OfflineDisabledWrap explain message="Sharing a routine needs a connection.">
        <button type="button" className="soft-button pressable" onClick={() => setShared(!shared)} disabled={pending}>
          {shared ? 'Undo' : `Share with ${group}`}
        </button>
      </OfflineDisabledWrap>
    </div>
  );
}
