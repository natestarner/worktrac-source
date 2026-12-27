import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { listPrograms } from '../../api/programs';
import { queryKeys } from '../../api/queryKeys';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { runSlot } from '../../lib/programEntries';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { DONE, SKIPPED, activeProgram, nextDay, planOf } from '../../utils/programPlan';
import { dayAhead, doneText, finishText, isWeekDone, lengthText, pictureStep, programWho, slotName, slotStateText, weekText } from '../../utils/programWords';
import { routineFacts } from '../../utils/routineCard';
import BackLink, { ForwardLink } from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import ExerciseThumb from '../shared/ExerciseThumb';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import RefreshIndicator from '../shared/RefreshIndicator';
import SectionLabel from '../shared/SectionLabel';
import Skeleton from '../shared/Skeleton';
import { IconCheck, IconChevronRight, IconClipboardList, IconEllipsis, IconPlay } from '../shared/icons';
import { routinePagePath } from '../routines/routineRoutes';
import TypeLine from '../routines/TypeLine';
import { useRoutineStart } from '../routines/useRoutineStart';
import { ROUTINES_PATH } from '../routines/routineRoutes';
import ProgramBar from './ProgramBar';
import { ProgramMenuSheet, StartProgramSheet, SwapSheet, TrainingDaysSheet, WeekSheet, WorkoutSheet } from './ProgramSheets';
import { useOpenProgramBuilder } from './useOpenProgramBuilder';
import { useProgramActions } from './useProgramActions';

// A program's own page: where this person is in it, this week's workouts, and the other weeks one tap away.
// Everything is worked out from the lists this device already holds (utils/programPlan.js), so it reads and
// works the same with no signal; only starting, stopping and choosing days need one (useProgramActions.js).
export default function ProgramPage() {
  const { programId } = useParams();
  const { state } = useLocation();
  const fromLog = state?.from === 'log';
  const goBack = useGoBack(fromLog ? '/app/log' : ROUTINES_PATH);
  const { activePersonId } = useAppState();
  const { programs, loading, unavailable, isFetching, updatedAt } = usePrograms(activePersonId);
  const program = programs.find((p) => String(p.id) === programId) ?? null;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [programId]);

  return (
    <div className="routine-page">
      {/* Another person's page is another place: nothing open on this one carries over. */}
      {program ? (
        <Program key={`${activePersonId}:${program.id}`} program={program} programs={programs} fromLog={fromLog} goBack={goBack} notices={<><RefreshIndicator show={isFetching && !loading} /><OfflineDataNotice updatedAt={updatedAt} /></>} />
      ) : (
        <>
          <BackLink onClick={goBack}>{fromLog ? '← Log' : '← Routines'}</BackLink>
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

function Program({ program, programs, fromLog, goBack, notices }) {
  const navigate = useNavigate();
  const { activePersonId, programDraft, clearProgramDraft } = useAppState();
  const { account, people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { openConfirm } = useUI();
  const { routines, everyRoutine } = useRoutines(activePersonId);
  const { openProgramBuilder } = useOpenProgramBuilder(programs);
  const { exercises } = useExercises();
  const exerciseById = useMemo(() => new Map((exercises ?? []).map((e) => [e.id, e])), [exercises]);
  const { startRoutine, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  const actions = useProgramActions(activePersonId, program);
  const [open, setOpen] = useState(null); // the sheet: 'menu' | 'days' | 'week' | 'start' | a slot | { swap: slot }
  const [shownWeek, setShownWeek] = useState(null); // a week tapped open; null follows the one they are on

  const canWrite = canWritePerson(activePersonId);
  const doing = program.mine != null && program.mine.endedAt == null;
  const plan = planOf(program);
  const week = plan.weeks.find((w) => w.number === shownWeek) ?? plan.current ?? plan.weeks[0];
  const day = doing ? nextDay(program) : null;
  const finish = doing ? finishText(program, plan) : null;
  const name = (id) => (people ?? []).find((p) => p.id === id)?.name;
  // What was done there can have been another routine: it is pictured by its name, the one thing kept of it.
  const routineOf = (slot) =>
    everyRoutine.find(slotName(slot) === slot.workout.name ? (r) => r.id === slot.workout.routineId : (r) => r.name === slotName(slot));
  const canChange = canWrite && program.editable;
  const close = () => setOpen(null);

  function start(slot, routine = routineOf(slot)) {
    startRoutine(routine, { slot: runSlot(program.id, slot), people: program.people });
  }

  async function remove() {
    if (!(await actions.remove())) return;
    if (programDraft?.programId === program.id) clearProgramDraft(); // changes to it have nowhere to go
    navigate(ROUTINES_PATH, { replace: true });
    actions.refresh();
  }

  function showWeek(number) {
    setShownWeek(number);
    window.scrollTo(0, 0);
  }

  return (
    <>
      <BackLink
        onClick={goBack}
        aside={
          ((doing && canWrite) || canChange) && (
            <ForwardLink onClick={() => setOpen('menu')} aria-label={`More: ${program.name}`}>
              <IconEllipsis size={22} />
            </ForwardLink>
          )
        }
      >
        {fromLog ? '← Log' : '← Routines'}
      </BackLink>
      {notices}

      <TypeLine
        className="type-line--page"
        tags={['Program']}
        others={[program.family && capitalize(accountVocab(account?.vocab).group), programWho(program)]}
      />
      <h1 className="routine-page-title">{program.name}</h1>
      {program.mine ? (
        <>
          <div className="routine-page-meta">
            {[doneText(plan), plan.finished ? 'Finished' : !doing ? 'Stopped' : finish && `Around ${finish}`].filter(Boolean).join(' · ')}
          </div>
          <ProgramBar plan={plan} />
        </>
      ) : (
        <div className="routine-page-meta">{lengthText(program)}</div>
      )}
      {program.note && <p className="program-note">{program.note}</p>}

      <div className="picker-section-head program-week-head">
        <SectionLabel>Week {week.number}</SectionLabel>
        {doing && <span className="program-row-sub">{week.left > 0 ? `${week.left} to go` : weekText(week)}</span>}
      </div>
      <Card className="program-list">
        {week.slots.map((slot) => (
          <SlotRow
            key={slot.workout.id}
            slot={slot}
            routine={routineOf(slot)}
            exerciseById={exerciseById}
            isNext={doing && slot === plan.next}
            text={slot.state ? slotStateText(slot, week) : doing && slot === plan.next ? ['Next', day && dayAhead(day)].filter(Boolean).join(' · ') : null}
            onOpen={() => (doing && canWrite ? setOpen(slot) : navigate(routinePagePath(slot.workout.routineId)))}
            onStart={doing && canWrite && slot === plan.next && routineOf(slot) ? () => start(slot) : null}
          />
        ))}
      </Card>

      {plan.weeks.length > 1 && (
        <>
          <SectionLabel className="program-week-head">Other weeks</SectionLabel>
          <Card className="program-list">
            {plan.weeks.filter((w) => w !== week).map((w) => (
              <button key={w.number} type="button" className="program-row pressable" onClick={() => showWeek(w.number)}>
                {isWeekDone(w) && <StateMark state={DONE} />}
                <span className="program-row-text">
                  <span className="program-row-name">Week {w.number}</span>
                  <span className="program-row-sub">{weekText(w)}</span>
                </span>
                <IconChevronRight size={18} />
              </button>
            ))}
          </Card>
        </>
      )}

      {!doing && canWrite && (
        <div className="routine-page-bar">
          {program.mine && !plan.finished ? (
            <>
              <OfflineDisabledWrap message="Starting a program needs a connection.">
                <Button variant="primary" style={{ flex: 1 }} onClick={() => actions.start({ trainingDays: program.mine.trainingDays })}>
                  Carry on
                </Button>
              </OfflineDisabledWrap>
              <OfflineDisabledWrap message="Starting a program needs a connection.">
                <Button style={{ flex: 1 }} onClick={() => setOpen('start')}>Start again</Button>
              </OfflineDisabledWrap>
            </>
          ) : (
            <OfflineDisabledWrap explain message="Starting a program needs a connection.">
              <Button variant="primary" style={{ flex: 1 }} onClick={() => setOpen('start')}>
                {program.mine ? 'Do it again' : 'Start program'}
              </Button>
            </OfflineDisabledWrap>
          )}
        </div>
      )}
      {doing && plan.finished && canWrite && (
        <div className="routine-page-bar">
          <Button variant="primary" style={{ flex: 1 }} onClick={actions.startOver}>Do it again</Button>
        </div>
      )}

      {open === 'menu' && (
        <ProgramMenuSheet
          program={program}
          plan={doing ? plan : null}
          onClose={close}
          onDays={() => setOpen('days')}
          onRepeat={() => actions.goTo(plan.current)}
          onGoTo={() => setOpen('week')}
          onStartOver={() =>
            openConfirm('You go back to week 1. Your workouts stay in History.', actions.startOver, {
              title: `Start ${program.name} over?`,
              confirmLabel: 'Start over',
              destructive: false,
            })
          }
          onStop={() => actions.stop(`${program.name} stopped. Your place is kept.`)}
          onEdit={canChange ? () => openProgramBuilder(program.id) : null}
          onDelete={
            canChange
              ? () => openConfirm(deleteText(program, accountVocab(account?.vocab)), remove, { title: `Delete "${program.name}"?` })
              : null
          }
        />
      )}
      {open === 'days' && (
        <TrainingDaysSheet
          name={name(activePersonId)}
          program={program}
          left={plan.left}
          initial={program.mine.trainingDays}
          onClose={close}
          onSave={async (days) => {
            if (await actions.setTrainingDays(days)) close();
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
            setShownWeek(null);
            if (w.number !== plan.current?.number) actions.goTo(w);
          }}
        />
      )}
      {open === 'start' && (
        <StartFor
          program={program}
          people={(people ?? []).filter((p) => canWritePerson(p.id))}
          activePersonId={activePersonId}
          onClose={close}
          onStart={async (request) => {
            if (await actions.start(request)) close();
          }}
        />
      )}
      {open?.workout && (
        <WorkoutSheet
          slot={open}
          nextName={plan.next && plan.next.workout.id !== open.workout.id ? plan.next.workout.name : null}
          onClose={close}
          onStart={routineOf(open) ? start : null}
          onMarkDone={actions.markDone}
          onSkip={actions.skip}
          onSwap={routines.some((r) => r.id !== open.workout.routineId) ? (slot) => setOpen({ swap: slot }) : null}
          onUndo={actions.undo}
          onSee={(slot) => navigate(routinePagePath(slot.workout.routineId))}
        />
      )}
      {open?.swap && (
        <SwapSheet
          slot={open.swap}
          routines={routines}
          onClose={close}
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
    program.workouts.some((w) => w.own) ? 'The routines that came with it go too.' : 'The routines in it stay on your list.',
    'Workouts you’ve done stay in History.',
  ]
    .filter(Boolean)
    .join(' ');
}

// The start sheet, with what each person is doing now: their lists are the ones kept for offline.
function StartFor({ program, people, ...sheet }) {
  const lists = useQueries({
    queries: people.map((p) => ({ queryKey: queryKeys.programs(p.id), queryFn: () => listPrograms(p.id) })),
  });
  const doing = {};
  people.forEach((p, i) => {
    const active = activeProgram(lists[i].data);
    if (active && active.id !== program.id) doing[p.id] = active.name;
  });
  return <StartProgramSheet program={program} people={people} doing={doing} {...sheet} />;
}

function StateMark({ state, isNext = false }) {
  return (
    <span className={`program-mark${state === DONE ? ' program-mark--done' : ''}${isNext ? ' program-mark--next' : ''}`} aria-hidden="true">
      {state === DONE && <IconCheck size={14} />}
      {state === SKIPPED && <span className="program-mark-skipped" />}
    </span>
  );
}

// The name is the row's button, stretched over it (RoutineCard's way), so Start keeps its own taps.
function SlotRow({ slot, routine, exerciseById, isNext, text, onOpen, onStart }) {
  const step = pictureStep(routine);
  return (
    <div className="program-row">
      <StateMark state={slot.state} isNext={isNext} />
      <ExerciseThumb exercise={step ? (exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }) : null} />
      <span className="program-row-text">
        <button type="button" className="program-row-open" onClick={onOpen}>{slotName(slot)}</button>
        <span className="program-row-sub">{text ?? (routine ? routineFacts(routine, exerciseById).lead : null)}</span>
      </span>
      {onStart ? (
        <button type="button" className="routine-card-start pressable" onClick={onStart} aria-label={`Start ${slot.workout.name}`}>
          <IconPlay size={14} />
          Start
        </button>
      ) : (
        <IconChevronRight size={18} />
      )}
    </div>
  );
}
