import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { isTimedRoutine } from '../../utils/timedSteps';
import { lastDoneLine, routineMeta, routineWho } from '../../utils/routineCard';
import Card from '../shared/Card';
import IconButton from '../shared/IconButton';
import { IconEllipsis, IconPlay } from '../shared/icons';
import RoutineDrawings from './RoutineDrawings';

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
// ("Unsaved edits" on the Log page).
export default function RoutineCard({ routine, personId, exerciseById, onOpen, onStart, onMenu, note = null, children }) {
  const { account, people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const who = routineWho(routine);
  const last = lastDoneLine(routine);
  const together = facesFor(routine, people);
  const viewOnly = !canWritePerson(personId);

  return (
    <Card className="routine-card" data-testid="routine-card" data-routine-id={routine.id}>
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>
          {routine.name}
        </button>
      </h3>
      {(routine.family === true || isTimedRoutine(routine) || routine.shareCode) && (
        <div className="routine-card-tags">
          {routine.family === true && (
            <span className="routine-tag">{capitalize(accountVocab(account?.vocab).group)}</span>
          )}
          {isTimedRoutine(routine) && <span className="routine-tag">Timed</span>}
          {/* Its link is on (Duet loop 2, round 1). shareCode reaches only someone who may share it. */}
          {routine.shareCode && (
            <span className="routine-tag routine-tag--shared" title="Anyone with the link can see it">
              Shared
            </span>
          )}
        </div>
      )}
      <div className="routine-card-meta">{routineMeta(routine)}</div>
      {who && <div className="routine-card-who">{who}</div>}
      {note && <div className="routine-card-note">{note}</div>}
      <RoutineDrawings routine={routine} exerciseById={exerciseById} onOpen={onOpen} />
      {children && <div className="routine-card-above">{children}</div>}
      <div className="routine-card-foot">
        {together.length > 0 && (
          <span className="routine-card-faces" aria-hidden="true">
            {together.map((p) => (
              <i key={p.id}>{p.name.trim().slice(0, 1).toUpperCase()}</i>
            ))}
          </span>
        )}
        <span className={`routine-card-last${last.today ? ' routine-card-last--today' : ''}`}>
          {last.text}
          {together.length > 0 && <span className="sr-only">{` · with ${joinNames(together.map((p) => p.name))}`}</span>}
        </span>
        {/* No Start for the routine already in this phone's player: its row above opens it, and
            starting it again would start it over (Duet, Dec 16; the caller passes no onStart). */}
        {viewOnly ? (
          <span className="routine-card-viewonly">View only</span>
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

// The faces of who did it together last time: a family routine done by two or more people. Done alone,
// or where members can't see each other (the server sends no one then), shows none. Only people this
// device knows by name.
function facesFor(routine, people) {
  if (!routine?.family) return [];
  const ids = (routine.lastTogether ?? []).map(String);
  if (ids.length < 2) return [];
  const byId = new Map((people ?? []).map((p) => [String(p.id), p]));
  return ids.map((id) => byId.get(id)).filter((p) => p?.name);
}

function joinNames(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
