import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { isTimedRoutine } from '../../utils/timedSteps';
import { lastDoneLine, routineMeta, routineWho } from '../../utils/routineCard';
import Card from '../shared/Card';
import IconButton from '../shared/IconButton';
import { IconEllipsis, IconLock, IconPlay } from '../shared/icons';
import RoutineDrawings from './RoutineDrawings';
import RoutineUpdateLine from './RoutineUpdate';

// One routine, as the Routines list and the Log page's "Start a routine" both show it (the routines
// list hand-off, phase 1): the name (two lines, then "…"), its tags, one meta line, who it comes from,
// the drawings, then a last line with when it was last done and a round Start.
//
// Tapping the card opens the routine's page. The name is that link's button, stretched over the card
// (`.routine-card-open::after`), so the card is not a button holding buttons: Start, ⋯, the drawings
// row and the Join / in-player row sit above the stretch and keep their own taps. A screen reader hears
// the name, meta, who, last done and "Start Upper Push", in that order; ⋯ comes last in the DOM though
// it is drawn top right.
//
// `children` is the Join row or the "in the player" row, kept on the card above the last line
// (decided, loop 1). `onMenu` absent (the Log page) means no ⋯. `note` is a quiet line under the meta
// ("Unsaved edits" on the Log page). `showUpdate` (the Routines tab) adds "Pat S. updated this routine" on a
// copy whose original has changed; the Log page is for training, so it never asks there.
export default function RoutineCard({ routine, personId, exerciseById, onOpen, onStart, onMenu, note = null, showUpdate = false, children }) {
  const { account, people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const who = routineWho(routine);
  const last = lastDoneLine(routine);
  const viewOnly = !canWritePerson(personId);
  const ownerName = (people ?? []).find((p) => String(p.id) === String(personId))?.name ?? null;

  return (
    <Card className="routine-card" data-testid="routine-card" data-routine-id={routine.id}>
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>
          {routine.name}
        </button>
      </h3>
      {/* Every routine says how it plays: Timed, or Self-paced for one that isn't (Duet loop 5, N5). */}
      <div className="routine-card-tags">
        {routine.family === true && (
          <span className="routine-tag">{capitalize(accountVocab(account?.vocab).group)}</span>
        )}
        <span className="routine-tag">{isTimedRoutine(routine) ? 'Timed' : 'Self-paced'}</span>
        {/* Its link is on (Duet loop 2, round 1). shareCode reaches only someone who may share it. */}
        {routine.shareCode && (
          <span className="routine-tag routine-tag--shared" title="Anyone with the link can see it">
            Shared
          </span>
        )}
      </div>
      <div className="routine-card-meta">{routineMeta(routine)}</div>
      {who && <div className="routine-card-who">{who}</div>}
      {note && <div className="routine-card-note">{note}</div>}
      {showUpdate && <RoutineUpdateLine routine={routine} personId={personId} />}
      <RoutineDrawings routine={routine} exerciseById={exerciseById} onOpen={onOpen} />
      {children && <div className="routine-card-above">{children}</div>}
      <div className="routine-card-foot">
        <span className={`routine-card-last${last.today ? ' routine-card-last--today' : ''}`}>
          {last.text}
        </span>
        {/* No Start for the routine already in this phone's player: its row above opens it, and
            starting it again would start it over (Duet, Dec 16; the caller passes no onStart). */}
        {/* Someone else's routine: whose it is, with a lock, where Start would be (Duet loop 5, N23). */}
        {viewOnly ? (
          <span className="routine-card-viewonly">
            <IconLock size={14} />
            {ownerName ? `${ownerName}’s routine` : 'View only'}
          </span>
        ) : onStart && (
          <button type="button" className="routine-card-start pressable" onClick={onStart} aria-label={`Start ${routine.name}`}>
            <IconPlay size={14} />
            Start
          </button>
        )}
      </div>
      {onMenu && (
        <IconButton
          className="routine-card-more"
          icon={IconEllipsis}
          label={`More: ${routine.name}`}
          onClick={onMenu}
        />
      )}
    </Card>
  );
}
