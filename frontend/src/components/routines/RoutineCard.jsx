import { useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useRoutines } from '../../hooks/useRoutines';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { lastDoneLine, routineFacts, routineWho } from '../../utils/routineCard';
import { onlyStartedAnyToday } from '../../utils/routineTrends';
import { routineTags, sameTag } from '../../utils/workoutType';
import Card from '../shared/Card';
import Facts from '../shared/Facts';
import IconButton from '../shared/IconButton';
import { IconEllipsis, IconLock, IconPlay } from '../shared/icons';
import CardPictures from './CardPictures';
import RoutineDrawings from './RoutineDrawings';
import RoutineUpdateLine from './RoutineUpdate';
import TypeLine from './TypeLine';

// One routine, as the Routines list and the Log page's "Start a routine" both show it (the routines
// list hand-off, phase 1), calmer since Nate's "still a lot of stacking" (Dec 27, 2026): one line with what
// kind of workout it is and whose (TypeLine), the name (two lines, then "…"), the drawings, then how long and how
// it plays over when it was last done, beside a round Start. The routine's page says the rest.
//
// Tapping the card opens the routine's page. The name is that link's button, stretched over the card
// (`.routine-card-open::after`), so the card is not a button holding buttons: Start, ⋯, the drawings
// row and the Join / in-player row sit above the stretch and keep their own taps. A screen reader hears
// the type line, the name, the drawings, the size, last done and "Start Upper Push", in that order; ⋯ comes last
// in the DOM though it is drawn top right.
//
// `children` is the Join row or the "in the player" row, kept on the card above the last line
// (decided, loop 1). `onMenu` absent (the Log page) means no ⋯. `note` is a quiet line under the name
// ("Unsaved edits" on the Log page). `showUpdate` (the Routines tab) adds "Pat S. updated this routine" on a
// copy whose original has changed; the Log page is for training, so it never asks there. `last` ({ text }) takes
// the last line's place, and `quietStart` outlines Start: a program's next workout (programs/ProgramNext.jsx).
export default function RoutineCard({ routine, personId, exerciseById, onOpen, onStart, onMenu, note = null, showUpdate = false, last = null, quietStart = false, children }) {
  const { account, people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const who = routineWho(routine);
  const lastLine = last ?? lastDoneLine(routine);
  const LastLine = lastLine.today ? TodayLine : Line;
  const facts = routineFacts(routine, exerciseById);
  const viewOnly = !canWritePerson(personId);
  const ownerName = (people ?? []).find((p) => String(p.id) === String(personId))?.name ?? null;

  return (
    <Card className="routine-card" data-testid="routine-card" data-routine-id={routine.id}>
      <TypeLine
        fit
        // Not a second time over a routine that is called that, as one saved from a workout is.
        tags={routineTags(routine, (id) => exerciseById?.get(id)).filter((tag) => !sameTag(tag, routine.name))}
        others={[
          routine.family === true && capitalize(accountVocab(account?.vocab).group),
          // One source: "From Huddle" before "Managed by Nate", which the page still says.
          who?.split(' · ')[0],
          // Its link is on (Duet loop 2, round 1). shareCode reaches only someone who may share it, and the
          // Log page (no ⋯), which is for training, leaves it out.
          routine.shareCode && onMenu && 'Shared',
        ]
          .filter(Boolean)
          .slice(0, 2)}
      />
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>
          {routine.name}
        </button>
      </h3>
      {note && <div className="routine-card-note">{note}</div>}
      {showUpdate && <RoutineUpdateLine routine={routine} personId={personId} />}
      <CardPictures cover={routine.cover}>
        <RoutineDrawings routine={routine} exerciseById={exerciseById} onOpen={onOpen} />
      </CardPictures>
      {children && <div className="routine-card-above">{children}</div>}
      <div className="routine-card-foot">
        <div className="routine-card-foot-text">
          {/* Every routine says how it plays: Timed, or Self-paced for one that isn't (Duet loop 5, N5). */}
          <div className="routine-card-facts">
            <Facts parts={[facts.lead, facts.rest[0]]} />
          </div>
          <LastLine line={lastLine} routine={routine} personId={personId} />
        </div>
        {/* No Start for the routine already in this phone's player: its row above opens it, and
            starting it again would start it over (Duet, Dec 16; the caller passes no onStart). */}
        {/* Someone else's routine: whose it is, with a lock, where Start would be (Duet loop 5, N23). */}
        {viewOnly ? (
          <span className="routine-card-viewonly">
            <IconLock size={14} />
            {ownerName ? `${ownerName}’s routine` : 'View only'}
          </span>
        ) : onStart && (
          <button type="button" className={`routine-card-start pressable${quietStart ? ' routine-card-start--quiet' : ''}`} onClick={onStart} aria-label={`Start ${routine.name}`}>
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

function Line({ line }) {
  return <div className={`routine-card-last${line.today ? ' routine-card-last--today' : ''}`}>{line.text}</div>;
}

// Done today, or only started: this person's own sets say which. A component of its own, so only a card done today
// reads History; one it isn't here for says "Done today", which is all the list knows.
function TodayLine({ routine, personId }) {
  const { history, live, status } = useStatsFromHistory(personId);
  const { everyRoutine } = useRoutines(personId);
  const startedOnly = useMemo(
    () => status === 'ready' && onlyStartedAnyToday(routine, everyRoutine, history, live),
    [status, history, live, routine, everyRoutine],
  );
  return <Line line={lastDoneLine(routine, undefined, startedOnly)} />;
}
