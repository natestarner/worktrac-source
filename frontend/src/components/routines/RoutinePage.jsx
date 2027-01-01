import { useEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { routineForSlot, workoutOfSlot } from '../../utils/programNumbers';
import { planOf } from '../../utils/programPlan';
import { alsoInText, weekTitle } from '../../utils/programWords';
import { routineFacts, routineMeta, routineMetaExtra, routineWho } from '../../utils/routineCard';
import { routineTags, sameTag } from '../../utils/workoutType';
import BackLink, { ForwardLink } from '../shared/BackLink';
import Button from '../shared/Button';
import Facts from '../shared/Facts';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import RefreshIndicator from '../shared/RefreshIndicator';
import Skeleton from '../shared/Skeleton';
import IconButton from '../shared/IconButton';
import { IconClipboardList, IconEllipsis, IconLock, IconPlay, IconShare } from '../shared/icons';
import { useQueryClient } from '@tanstack/react-query';
import { runSlot } from '../../lib/programEntries';
import { keepStepChoice } from '../../lib/stepChoice';
import CoverPicture from '../covers/CoverPicture';
import RoutineDrawings from './RoutineDrawings';
import RoutineSteps from './RoutineSteps';
import RoutineUpdateLine from './RoutineUpdate';
import ShareAfterAdding from './ShareAfterAdding';
import SharedCover from './SharedCover';
import TypeLine from './TypeLine';
import StartProgram from '../programs/StartProgram';
import { programPath } from '../programs/programRoutes';
import { ROUTINES_PATH } from './routineRoutes';
import { useSettledIn } from './addedMotion';
import { useOpenBuilder } from './useOpenBuilder';
import { useRoutineMenu } from './useRoutineMenu';
import { useJoinableGroups } from './useJoinableGroups';
import { useRoutineStart } from './useRoutineStart';

// A routine's own page (the routines list hand-off, phase 1): up to four drawings, a line with every tag and
// who it comes from, the name, the meta line, then the steps as Warm-up, Workout (its circuits boxed) and Cool-down,
// in the builder's and the player's own containers.
// A bar at the bottom holds Start and Edit (Your targets for someone following a family routine
// somebody else manages, on a timed routine only). Someone who can only look gets no bar at all (Duet
// loop 5, N23): the notice at the top already says whose it is.
//
// It reads the routine from the list this device already holds (useRoutines), never a request of its
// own, so it opens offline and after a reload exactly as the list last read it: one code path in every
// mode. A list that has never been on this device says so, like the Routines tab
// (resilience.md's register: keyed on the read's state, never on connectivity).
//
// Share sits at the top, for the same routines and with the same sheet as the card's ⋯ menu
// (RoutineDto.canShare; Stop sharing is in the sheet). Nate, Dec 23. Beside it is that ⋯ itself, the card's
// own menu (useRoutineMenu), so Delete is here too (Nate, 2026-12-28).
//
// Opened from a card on the Routines tab or the Log page, or from the routine's progress; `location.state.from`
// names which, for the back link. Back is the browser's (useGoBack), so the list comes back where it was left
// (routinePageNav.js).
//
// Opened from a week of a program (`location.state.slot`, lib/programEntries.js#runSlot), it is the routine as it
// is that week: its own targets, and Start is that workout. A program's own routine opened any other way is its next
// workout, where it is that.
const BACK_TO = { log: '← Log', progress: '← Progress' };

export default function RoutinePage() {
  const { routineId: idParam } = useParams();
  const location = useLocation();
  const from = location.state?.from;
  const { activePersonId } = useAppState();
  const { account, people } = useAuth();
  const { canWritePerson, isMember } = useAccountAccess();
  const { everyRoutine: routines, loading, unavailable, isFetching, updatedAt } = useRoutines(activePersonId);
  const { exercises: catalog } = useExercises();
  const exerciseById = useMemo(() => new Map((catalog ?? []).map((e) => [e.id, e])), [catalog]);
  const { openBuilder } = useOpenBuilder(routines);
  const timedPlay = useTimedPlay();
  const queryClient = useQueryClient();
  const { programs, active } = usePrograms(activePersonId);
  const plain = routines.find((r) => String(r.id) === String(idParam)) ?? null;
  const joinable = useJoinableGroups({
    enabled: plain?.family === true && canWritePerson(activePersonId) && hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES),
    personId: activePersonId,
  });
  const { startRoutine, resumeRoutine, isUnderWay, startsVersion, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true, joinable });
  // Not one kept in this page's history whose workout has been taken out since, or holds another routine.
  const opened = workoutOfSlot(programs, location.state?.slot, plain?.id) && location.state.slot;
  const program = programs.find((p) => p.id === (opened?.programId ?? plain?.programId));
  // Opened from elsewhere (Log's card, Trends, its address, a switch to somebody else and back), a program's own
  // routine is still that program's: its next workout when this is it, which is what Start would count
  // (programEntries.js#nextWorkoutAs). Duet, 2027-01-01, R09 and R11.
  const next = !opened && program ? planOf(program).next : null;
  const slot = opened || (next && next.workout.routineId === plain.id ? runSlot(program.id, next) : null);
  const routine = routineForSlot(plain, slot, programs);
  const week = routine !== plain && planOf(program).weeks.find((w) => w.lap === slot.lap && w.week === slot.week);
  const alsoIn = plain && alsoInText(active, routines, plain, (copy) => startsVersion(plain, copy));
  const doing = program?.mine != null && program.mine.endedAt == null;
  const asWorkout = doing && slot ? { slot, people: program.people } : null;
  const programId = slot?.programId ?? routine?.programId;
  const home = programId != null ? programPath(programId) : ROUTINES_PATH;
  const goBack = useGoBack(from === 'log' ? '/app/log' : home);
  const vocab = accountVocab(account?.vocab);
  // A routine marked for the group that asks nobody who is doing it: with privacy on Private it starts
  // for the person on screen alone, and nothing said why the tag was there (Duet, 2026-12-25). Only for
  // the account holder, whose setting it is.
  const startsForOne =
    routine?.family === true &&
    !isMember &&
    account?.membersSeeEveryone === false &&
    (people?.length ?? 0) > 1 &&
    hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES);
  // The routine this phone's player already holds: the page opens it, as the card's row does, and
  // never starts it over (Duet, Dec 16).
  const inPlayer =
    routine != null &&
    timedPlay.run != null &&
    String(timedPlay.run.routineId) === String(routine.id) &&
    timedPlay.includes(activePersonId);

  // Once it is deleted there is no page to stay on: back to the list it was opened from, in its place.
  // Opened from anywhere else (its progress, a shared link), Back is another page about the same routine,
  // so it goes to Routines. Whoever left while it was being deleted stays where they went.
  const navigate = useNavigate();
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  function leaveDeleted() {
    if (!onScreen.current) return;
    if (from === 'routines' || from === 'log') goBack();
    else navigate(ROUTINES_PATH, { replace: true });
  }
  const { openMenu, openShare, sheets } = useRoutineMenu({ openBuilder, exerciseById, from: 'routine', onDeleted: leaveDeleted });

  // A list scrolled down would otherwise open this page part way down it.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [idParam]);
  const settledIn = useSettledIn();

  return (
    <div className="routine-page" ref={settledIn}>
      <BackLink
        onClick={goBack}
        aside={
          routine && (
            <div className="routine-page-tools">
              {routine.canShare === true && (
                <OfflineDisabledWrap message="Sharing a routine needs a connection.">
                  <ForwardLink onClick={() => openShare(routine)}>
                    <IconShare size={18} />
                    {routine.shareCode ? 'Share link' : 'Share'}
                  </ForwardLink>
                </OfflineDisabledWrap>
              )}
              <IconButton icon={IconEllipsis} label={`More: ${routine.name}`} onClick={() => openMenu(plain)} />
            </div>
          )
        }
      >
        {BACK_TO[from] ?? (programId != null ? '← Program' : '← Routines')}
      </BackLink>
      <RefreshIndicator show={isFetching && !loading} />
      <OfflineDataNotice updatedAt={updatedAt} />

      {loading && (
        <Card>
          <Skeleton width={200} height={22} style={{ marginBottom: 12 }} />
          <Skeleton width={160} height={14} style={{ marginBottom: 20 }} />
          <Skeleton width="100%" height={120} />
        </Card>
      )}

      {!loading && unavailable && (
        <EmptyState
          icon={IconClipboardList}
          title="Routines need a connection the first time."
          body="You can still log any exercise from the Log tab."
        />
      )}

      {!loading && !unavailable && !routine && (
        <EmptyState icon={IconClipboardList} title="This routine isn't in your list." body="It may have been deleted." />
      )}

      {routine && (
        <>
          <PageBody
            routine={routine}
            exerciseById={exerciseById}
            familyWord={capitalize(vocab.group)}
            notice={
              <>
                {startsForOne && (
                  <p className="routine-page-who">
                    Starts for one person at a time while{' '}
                    <Link to="/app/settings/privacy" className="help-inline-link">{capitalize(vocab.member)} privacy</Link> is Private.
                  </p>
                )}
                {week && <p className="routine-page-who">{`${weekTitle(week)}, with its own targets.`}</p>}
                {alsoIn && <p className="routine-page-who">{alsoIn}</p>}
                <RoutineUpdateLine routine={routine} personId={activePersonId} />
                {location.state?.justAdded && canWritePerson(activePersonId) && (
                  <ShareAfterAdding routine={plain} personId={activePersonId} exerciseById={exerciseById} />
                )}
              </>
            }
            unit={account?.defaultUnit}
            onChoose={
              canWritePerson(activePersonId)
                ? (step, exercise) => keepStepChoice(queryClient, { personId: activePersonId, routineId: routine.id, stepId: step.id, exercise })
                : null
            }
          />
          <PageBar
            routine={routine}
            personId={activePersonId}
            canWrite={canWritePerson(activePersonId)}
            ownerName={(people ?? []).find((p) => String(p.id) === String(activePersonId))?.name ?? null}
            familyAccess={hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES)}
            // On its own it would count for nothing in the program, and somebody new thought they had begun (Duet,
            // 2026-12-31, F10): so the program is started first, and then this workout.
            startsWith={program && !doing ? <StartProgram program={program} personId={activePersonId} named /> : null}
            onStart={() => startRoutine(plain, asWorkout)}
            onOpen={inPlayer ? timedPlay.openPlayer : isUnderWay(plain, asWorkout) ? () => resumeRoutine(plain, asWorkout) : null}
            openLabel={inPlayer ? 'Open in the player' : 'Open'}
            onEdit={() => openBuilder(routine.id, ...(week ? [{ state: { ownNumbersIn: week.number } }] : []))}
          />
        </>
      )}
      {sheets}
      {whoSheet}
    </div>
  );
}

// Exported for the shared routine page (SharedRoutinePage), which draws the same body with "Shared by
// Pat S." in the who line, and for a shared program's workout (SharedProgramPage), which says `shared`.
export function PageBody({ routine, exerciseById, familyWord = 'Family', sharedBy = null, cover = false, coverLogo = null, notice = null, unit = null, onChoose = null, shared = null }) {
  const tags = routineTags(routine, (id) => exerciseById?.get(id)).filter((tag) => !sameTag(tag, routine.name));
  const who = sharedBy ? `Shared by ${sharedBy}` : routineWho(routine);

  if (cover) {
    // A shared link's page. The steps are the routine page's own.
    return (
      <>
        <SharedCover
          logo={coverLogo}
          cover={routine.cover}
          drawings={routine.exercises.length > 0 && <RoutineDrawings routine={routine} exerciseById={exerciseById} limit={4} />}
          tags={tags}
          sharedBy={sharedBy}
          name={routine.name}
          facts={routineFacts(routine, exerciseById, { full: true })}
        />
        <RoutineSteps routine={routine} exerciseById={exerciseById} shared="routine" />
      </>
    );
  }
  const extra = routineMetaExtra(routine);

  return (
    <>
      {/* The card's drawings, the first four (initials for your own exercises, as on the card; Duet,
          round 1), or its creator's photo. Hidden from a screen reader: the steps below name every exercise. */}
      <CoverPicture
        cover={routine.cover}
        className="routine-page-photo"
        fallback={routine.exercises.length > 0 && (
          <div className="routine-page-strip" aria-hidden="true">
            <RoutineDrawings routine={routine} exerciseById={exerciseById} limit={4} />
          </div>
        )}
      />
      <TypeLine
        className="type-line--page"
        tags={tags}
        others={[routine.family === true && familyWord, ...(who?.split(' · ') ?? []), routine.shareCode && 'Shared']}
      />
      <h1 className="routine-page-title">{routine.name}</h1>
      <div className="routine-page-meta"><Facts parts={routineMeta(routine)} /></div>
      {/* The untimed steps and rests until ready, on a smaller second line (N22). */}
      {extra && <div className="routine-page-meta-extra">{extra}</div>}
      {notice}
      <RoutineSteps routine={routine} exerciseById={exerciseById} unit={unit} onChoose={onChoose} shared={shared} />
    </>
  );
}

// The bottom bar, in the page's flow and stuck above the session bar (--bottom-bar-height, which the
// session bar sets while it is on screen), full width, at the height of the old Start routine button.
function PageBar({ routine, personId, canWrite, ownerName, familyAccess, startsWith, onStart, onOpen, openLabel, onEdit }) {
  // Someone else's routine: whose it is, with a lock, where Start would be (Duet loop 5, N23), as the
  // card does. In flow, not the sticky bar: there is nothing to press.
  if (!canWrite) {
    return (
      <p className="routine-page-viewonly">
        <IconLock size={16} />
        {ownerName ? `${ownerName}’s routine` : 'View only'}
      </p>
    );
  }
  const editable = routine.editable !== false;
  const targets = !editable && familyAccess;
  return (
    <div className="routine-page-bar">
      {onOpen ? (
        <Button variant="primary" onClick={onOpen} aria-label={openLabel === 'Open' ? `Open ${routine.name}` : undefined} style={{ flex: 1 }}>
          {openLabel}
        </Button>
      ) : startsWith ?? (
        <Button variant="primary" onClick={onStart} aria-label={`Start ${routine.name}`} style={{ flex: 1 }}>
          <IconPlay size={16} />
          Start
        </Button>
      )}
      {editable && (
        <OfflineDisabledWrap message="Editing a routine needs a connection.">
          <ReadOnlyWrap personId={personId}>
            <Button onClick={onEdit} style={{ flex: 1 }}>
              Edit
            </Button>
          </ReadOnlyWrap>
        </OfflineDisabledWrap>
      )}
      {targets && (
        <OfflineDisabledWrap message="Setting targets needs a connection.">
          <ReadOnlyWrap personId={personId}>
            <Button onClick={onEdit} style={{ flex: 1 }}>
              Your targets
            </Button>
          </ReadOnlyWrap>
        </OfflineDisabledWrap>
      )}
    </div>
  );
}
