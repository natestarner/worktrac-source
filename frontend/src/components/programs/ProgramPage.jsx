import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { useKeepPlace, useRestoreListScroll } from '../../hooks/useListScroll';
import { useProgramReminders } from '../../hooks/useProgramReminders';
import { usePrograms } from '../../hooks/usePrograms';
import { setReminder } from '../../lib/programReminders';
import { keepRoutinesView } from '../../lib/routinesView';
import { useRoutines } from '../../hooks/useRoutines';
import { runSlot } from '../../lib/programEntries';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { carriesOwnVideo } from '../../utils/exerciseVideo';
import { DONE, nextDay, planOf } from '../../utils/programPlan';
import { dayAhead, doneText, finishText, lengthText, programWho, sharedNames, slotName, slotStateText, startedText, weekText } from '../../utils/programWords';
import BackLink, { ForwardLink } from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import IconButton from '../shared/IconButton';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import RefreshIndicator from '../shared/RefreshIndicator';
import Skeleton from '../shared/Skeleton';
import { IconClipboardList, IconEllipsis, IconShare } from '../shared/icons';
import JoinRow from '../routines/JoinRow';
import { routinePagePath } from '../routines/routineRoutes';
import TypeLine from '../routines/TypeLine';
import { useJoinableGroups } from '../routines/useJoinableGroups';
import { useRoutineStart } from '../routines/useRoutineStart';
import { ROUTINES_PATH } from '../routines/routineRoutes';
import { useSettledIn } from '../routines/addedMotion';
import CoverPicture from '../covers/CoverPicture';
import CoverSheet from '../covers/CoverSheet';
import { ProgramExploreCard } from '../routines/ExploreCard';
import { routineChoices } from './routineChoices';
import FinishedWorkoutSheet from './FinishedWorkoutSheet';
import ProgramBar from './ProgramBar';
import ProgramNote from './ProgramNote';
import ProgramProgress from './ProgramProgress';
import ProgramWeeks, { SlotRow } from './ProgramWeeks';
import { freshlyDone } from './tickMotion';
import ShareProgramSheet from './ShareProgramSheet';
import ProgramUpdateLine from './ProgramUpdate';
import StartFor from './StartFor';
import StartProgram from './StartProgram';
import { ProgramMenuSheet, SwapSheet, TrainingDaysSheet, WeekSheet, WorkoutSheet } from './ProgramSheets';
import { useOpenProgramBuilder } from './useOpenProgramBuilder';
import { useOpenWeek } from './useOpenWeek';
import { useMovedWorkouts } from '../../hooks/useProgramProgress';
import { programPath } from './programRoutes';
import { useProgramActions } from './useProgramActions';

// A program's own page: where this person is in it, this week's workouts, and every week one tap away.
// Everything is worked out from the lists this device already holds (utils/programPlan.js), so it reads and
// works the same with no signal; only starting, stopping and choosing days need one (useProgramActions.js).
const BACK_TO = { log: '← Log', routines: '← Routines', routine: '← Routine', trends: '← Trends', history: '← History', shared: '← Back' };
const BACK_PATH = { log: '/app/log', trends: '/app/trends', history: '/app/history' };

export default function ProgramPage() {
  const { programId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { activePersonId } = useAppState();
  // Its own list, unless it was opened from somewhere else. The app opened again on this page has nothing to go back
  // to, and the Routines tab would open on its routines: so it is told which list was meant.
  const backTo = BACK_TO[state?.from] ?? '← Programs';
  const back = useGoBack(BACK_PATH[state?.from] ?? ROUTINES_PATH);
  const goBack = () => {
    if (!BACK_TO[state?.from]) keepRoutinesView(activePersonId, 'programs');
    back();
  };
  const { programs, loading, unavailable, isFetching, updatedAt } = usePrograms(activePersonId);
  const program = programs.find((p) => String(p.id) === programId) ?? null;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [programId]);
  useRestoreListScroll(program != null);
  const settledIn = useSettledIn();

  return (
    <div className="routine-page" ref={settledIn}>
      {/* Another person's page is another place: nothing open on this one carries over. */}
      {program ? (
        <Program key={`${activePersonId}:${program.id}`} program={program} programs={programs} backTo={backTo} goBack={goBack} notices={<><RefreshIndicator show={isFetching && !loading} /><OfflineDataNotice updatedAt={updatedAt} /></>} />
      ) : (
        <>
          {/* A week somebody else had open is one step more, and the step before is this same page. */}
          <BackLink onClick={state?.openWeek ? () => navigate(ROUTINES_PATH, { replace: true }) : goBack}>{backTo}</BackLink>
          {loading ? (
            <Card>
              <Skeleton width={200} height={22} style={{ marginBottom: 12 }} />
              <Skeleton width="100%" height={220} />
            </Card>
          ) : (
            <EmptyState
              icon={IconClipboardList}
              title={unavailable ? 'Programs need a connection the first time.' : "This program isn't here."}
              body={unavailable ? 'You can still log any exercise from the Log tab.' : 'It may be somebody else’s, or it may have been deleted.'}
            />
          )}
        </>
      )}
    </div>
  );
}

function Program({ program, programs, backTo, goBack, notices }) {
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  const { activePersonId, programDraft, clearProgramDraft, activeRoutineId } = useAppState();
  const { account, people } = useAuth();
  const { canWritePerson, hasPrivateClients, selfPersonId } = useAccountAccess();
  const { openConfirm, showToast } = useUI();
  const { routines, everyRoutine } = useRoutines(activePersonId);
  const { openProgramBuilder } = useOpenProgramBuilder(programs);
  const { exercises } = useExercises();
  const exerciseById = useMemo(() => new Map((exercises ?? []).map((e) => [e.id, e])), [exercises]);
  const actions = useProgramActions(activePersonId, program);
  const { login, reminders } = useProgramReminders();
  const [open, setOpen] = useState(null); // the sheet: 'menu' | 'days' | 'week' | 'share' | a slot | { swap: slot }

  const canWrite = canWritePerson(activePersonId);
  // Its workouts somebody is doing now on their own phone. As on Log, a program of one's own asks nothing.
  const joinableGroups = useJoinableGroups({
    enabled: canWrite && program.family && hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES),
    personId: activePersonId,
  });
  const timedPlay = useTimedPlay();
  const { startRoutine, runUnderWay, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true, joinable: joinableGroups });
  const doing = program.mine != null && program.mine.endedAt == null;
  const plan = planOf(program);
  const movedDays = useMovedWorkouts(activePersonId, program);
  const home = plan.current ?? plan.weeks[0];
  const openWeek = useOpenWeek(`${activePersonId}:${program.id}`, home.number);
  const week = plan.weeks.find((w) => w.number === openWeek.opened) ?? home;
  const justDone = freshlyDone(week);
  const day = doing ? nextDay(program) : null;
  const finish = doing ? finishText(program, plan) : null;
  const name = (id) => (people ?? []).find((p) => p.id === id)?.name;
  // What was done there can have been another routine: it is pictured by its name, the one thing kept of it.
  // The program's own first: one of the same name on the Routines tab is another routine.
  const routineOf = (slot) => {
    if (slotName(slot) === slot.workout.name) return everyRoutine.find((r) => r.id === slot.workout.routineId);
    const named = everyRoutine.filter((r) => r.name === slotName(slot));
    return named.find((r) => r.programId === program.id) ?? named[0];
  };
  const canChange = canWrite && program.editable;
  const choicesFor = (slot) =>
    routineChoices({
      uses: program.workouts,
      routineById: new Map(everyRoutine.map((r) => [r.id, r])),
      routines,
      except: slot.workout.routineId,
    });
  const joinable = everyRoutine.filter((r) => program.workouts.some((w) => w.routineId === r.id) && joinableGroups.has(String(r.id)));
  const close = () => setOpen(null);
  // Somebody it can still be started for.
  const canAdd = doing && (people ?? []).some((p) => canWritePerson(p.id) && p.id !== activePersonId && !program.people.includes(p.id));

  // Start is at the foot of the page, and what comes next is at the top of the weeks. A frame later: they are still
  // being drawn as under way.
  function showWeeks() {
    requestAnimationFrame(() => openWeek.weeks.current?.scrollIntoView?.({ block: 'start' }));
  }

  // Partway through it: Start opens it where they are (useRoutineStart.jsx), so it says so (Nate, 2027-01-01).
  // One in the timed player is under way from its first second, before anything is logged.
  const playing = timedPlay.run && timedPlay.includes(activePersonId)
    ? timedPlay.run.people.find((p) => String(p.personId) === String(activePersonId))?.program : null;
  const at = playing ?? runUnderWay?.program;
  const isUnderWay = (slot) => at?.programId === program.id && at.lap === slot.lap && at.workoutId === slot.workout.id;

  function start(slot, routine = (isUnderWay(slot) && everyRoutine.find((r) => r.id === activeRoutineId)) || routineOf(slot)) {
    startRoutine(routine, { slot: runSlot(program.id, slot), people: program.people }, { resume: isUnderWay(slot) });
  }

  async function remove() {
    if (!(await actions.remove())) return;
    if (programDraft?.programId === program.id) clearProgramDraft(); // changes to it have nowhere to go
    keepRoutinesView(activePersonId, 'programs'); // the list it was in
    openWeek.leaveFor(ROUTINES_PATH);
    actions.refresh();
  }

  async function duplicate() {
    const made = await actions.duplicate(programs);
    if (!made) return;
    keepRoutinesView(activePersonId, 'programs');
    navigate(programPath(made.id), { state: { from: 'programs' } });
  }

  // As it is that week, with the week's own targets.
  function see(slot) {
    keepPlace();
    navigate(routinePagePath(slot.workout.routineId), { state: { slot: runSlot(program.id, slot) } });
  }

  // What was done there: the routine it really was, on its own where it wasn't the program's.
  function seeDone(slot) {
    const routine = routineOf(slot);
    if (routine.id === slot.workout.routineId) return see(slot);
    keepPlace();
    navigate(routinePagePath(routine.id));
  }

  // The routine page's own bar and tools (RoutinePage.jsx), so Edit and Share are where they are there (Nate, 2026-12-30).
  const editButton = canChange && (
    <OfflineDisabledWrap message="Editing a program needs a connection.">
      <Button style={{ flex: 1 }} onClick={() => openProgramBuilder(program.id)}>Edit</Button>
    </OfflineDisabledWrap>
  );
  // An assistant, on the trainer's own page: they change nothing here, and give it to the clients (Nate, 2027-01-01).
  const givesToClients = !canWrite && hasPrivateClients && (people ?? []).some((p) => canWritePerson(p.id) && p.id !== selfPersonId);
  const starts = givesToClients ? (
    <OfflineDisabledWrap explain message="Starting a program needs a connection.">
      <Button variant="primary" style={{ flex: 1 }} onClick={() => setOpen('add')}>{`Start for ${accountVocab(account?.vocab).member}s`}</Button>
    </OfflineDisabledWrap>
  ) : canWrite && (doing ? (
    plan.finished && <Button variant="primary" style={{ flex: 1 }} onClick={() => actions.startOver()}>Do it again</Button>
  ) : (
    <StartProgram program={program} personId={activePersonId} onStarted={showWeeks} />
  ));

  // What went up is the news once it is finished, and comes after this week until then.
  const progress = <ProgramProgress personId={activePersonId} program={program} exerciseById={exerciseById} />;

  return (
    <>
      <BackLink
        onClick={goBack}
        aside={
          canWrite && (
            <div className="routine-page-tools">
              {program.canShare === true && (
                <OfflineDisabledWrap message="Sharing a program needs a connection.">
                  <ForwardLink onClick={() => setOpen('share')}>
                    <IconShare size={18} />
                    {program.shareCode ? 'Share link' : 'Share'}
                  </ForwardLink>
                </OfflineDisabledWrap>
              )}
              <IconButton icon={IconEllipsis} label={`More: ${program.name}`} onClick={() => setOpen('menu')} />
            </div>
          )
        }
      >
        {openWeek.opened == null ? backTo : openWeek.opened === home.number ? '← Program' : `← Week ${home.number}`}
      </BackLink>
      {notices}

      <CoverPicture cover={program.cover} className="routine-page-photo" />
      <TypeLine
        className="type-line--page"
        tags={['Program']}
        others={[program.family && capitalize(accountVocab(account?.vocab).group), programWho(program)]}
      />
      <h1 className="routine-page-title">{program.name}</h1>
      {program.mine ? (
        <>
          <div className="routine-page-meta">
            {[doneText(plan), plan.finished ? 'Finished' : !doing ? 'Stopped' : finish && `Finish around ${finish}`].filter(Boolean).join(' · ')}
          </div>
          <ProgramBar plan={plan} />
        </>
      ) : (
        <div className="routine-page-meta">{lengthText(program)}</div>
      )}
      {program.note && <ProgramNote note={program.note} />}
      <ProgramUpdateLine program={program} personId={activePersonId} />
      {joinable.length > 0 && (
        <div className="program-joins">
          {joinable.map((r) => (
            <JoinRow key={r.id} group={joinableGroups.get(String(r.id))} personId={activePersonId} routineName={r.name} />
          ))}
        </div>
      )}

      {plan.finished && progress}
      <div ref={openWeek.weeks} className="program-weeks">
        <ProgramWeeks between={!plan.finished && progress} plan={plan} week={week} onWeek={openWeek.open} aside={doing && (week.left > 0 ? `${week.left} to go` : weekText(week))}>
          {week.slots.map((slot) => (
            <SlotRow
              key={slot.workout.id}
              slot={slot}
              routine={routineOf(slot)}
              exerciseById={exerciseById}
              isNext={program.mine ? doing && slot === plan.next : null}
              justDone={slot === justDone}
              text={slot.state ? slotStateText(slot, week, undefined, movedDays.get(slot.entry.key)) : isUnderWay(slot) ? 'Under way' : doing && slot === plan.next ? ['Next', day && dayAhead(day)].filter(Boolean).join(' · ') : null}
              onOpen={() => (slot.state === DONE || (doing && canWrite) ? setOpen(slot) : see(slot))}
              underWay={isUnderWay(slot)}
              onStart={doing && canWrite && (slot === plan.next || (isUnderWay(slot) && !slot.state)) && routineOf(slot) ? () => start(slot) : null}
              quietStart={joinableGroups.has(String(routineOf(slot)?.id))}
            />
          ))}
        </ProgramWeeks>
      </div>

      {(starts || editButton) && (
        <div className="routine-page-bar">
          {starts}
          {editButton}
        </div>
      )}

      {open === 'menu' && (
        <ProgramMenuSheet
          program={program}
          plan={doing ? plan : null}
          onClose={close}
          remindedAt={reminders[activePersonId]}
          onDays={() => setOpen('days')}
          onRepeat={() => actions.repeat(plan.current)}
          onGoTo={() => setOpen('week')}
          onStartOver={() => actions.startOver()}
          onAddSomeone={canAdd ? () => setOpen('add') : null}
          onStop={() => actions.stop(`${program.name} stopped. Your place is kept.`)}
          onShare={program.canShare === true ? () => setOpen('share') : null}
          onCover={program.canAddCover === true ? () => setOpen('cover') : null}
          onEdit={canChange ? () => openProgramBuilder(program.id) : null}
          onDuplicate={duplicate}
          onDelete={
            canChange
              ? () => openConfirm(deleteText(program, accountVocab(account?.vocab)), remove, { title: `Delete "${program.name}"?` })
              : null
          }
        />
      )}
      {open === 'add' && (
        <StartFor
          program={program}
          onClose={close}
          onStart={async (request) => {
            if (await actions.start(request, startedText(program, request.personIds, activePersonId, people))) close();
          }}
        />
      )}
      {open === 'share' && (
        <ShareProgramSheet
          program={program}
          personId={activePersonId}
          withVideos={carriesOwnVideo(everyRoutine.filter((r) => program.workouts.some((w) => w.routineId === r.id)).flatMap((r) => r.exercises), exercises)}
          onClose={(how) => {
            close();
            if (how === 'stopped') showToast('Link turned off');
          }}
        />
      )}
      {open === 'cover' && (
        <CoverSheet
          kind="programs"
          id={program.id}
          personId={activePersonId}
          cover={program.cover}
          card={(photo) => <ProgramExploreCard opened={{ program, routines: everyRoutine.filter((r) => program.workouts.some((w) => w.routineId === r.id)), exerciseById }} photo={photo} />}
          onClose={close}
        />
      )}
      {open === 'days' && (
        <TrainingDaysSheet
          name={name(activePersonId)}
          program={program}
          left={plan.left}
          initial={program.mine.trainingDays}
          reminder={reminders[activePersonId] ?? null}
          onClose={close}
          onSave={async (days, reminder) => {
            setReminder(login, [activePersonId], reminder);
            if (days === (program.mine.trainingDays ?? 0) || (await actions.setTrainingDays(days))) close();
          }}
        />
      )}
      {open === 'week' && (
        <WeekSheet
          title="Go to another week"
          plan={plan}
          current={plan.current?.number}
          onClose={close}
          onPick={(w) => {
            close();
            openWeek.close();
            if (w.number !== plan.current?.number) actions.goTo(w);
          }}
        />
      )}
      {open?.state === DONE && (
        <FinishedWorkoutSheet
          personId={activePersonId}
          program={program}
          slot={open}
          day={slotStateText(open, plan.weeks.find((w) => w.number === open.weekNumber), undefined, movedDays.get(open.entry.key))}
          exerciseById={exerciseById}
          onClose={close}
          onSee={routineOf(open) ? seeDone : null}
          onUndo={doing && canWrite ? actions.undo : null}
        />
      )}
      {open?.workout && open.state !== DONE && (
        <WorkoutSheet
          slot={open}
          nextName={plan.next && plan.next.workout.name !== slotName(open) ? plan.next.workout.name : null}
          onClose={close}
          onStart={routineOf(open) ? start : null}
          onMarkDone={actions.markDone}
          onSkip={actions.skip}
          onSwap={Object.values(choicesFor(open)).some((list) => list.length > 0) ? (slot) => setOpen({ swap: slot }) : null}
          onUndo={actions.undo}
          onSee={see}
        />
      )}
      {open?.swap && (
        <SwapSheet
          slot={open.swap}
          choices={choicesFor(open.swap)}
          onClose={close}
          weekTargets={program.workouts.some((w) => w.routineId === open.swap.workout.routineId && (w.targets?.length > 0 || w.plan?.length > 0))}
          sharedBy={sharedNames(program, people)}
          onOnce={(routine) => start(open.swap, routine)}
          onEvery={canChange ? (routine) => actions.swapEvery(open.swap, routine) : null}
        />
      )}
      {whoSheet}
    </>
  );
}

function deleteText(program, vocab) {
  return [
    program.family && `Everyone in the ${vocab.account} loses it.`,
    program.workouts.some((w) => w.own) && 'Its routines go with it.',
    'Your Routines tab stays as it is.',
    'Workouts you’ve done stay in History.',
  ]
    .filter(Boolean)
    .join(' ');
}
