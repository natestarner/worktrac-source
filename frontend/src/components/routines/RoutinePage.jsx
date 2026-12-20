import { useEffect, useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { useRoutines } from '../../hooks/useRoutines';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { formatRestTime } from '../../utils/datetime';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { routineMeta, routineWho } from '../../utils/routineCard';
import { COUNTDOWN, MAIN, SECTIONS, SECTION_NAMES, hasSections, isTimedRoutine, roundsOf, sectionOf } from '../../utils/timedSteps';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import ExerciseThumb from '../shared/ExerciseThumb';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import RefreshIndicator from '../shared/RefreshIndicator';
import Skeleton from '../shared/Skeleton';
import { IconClipboardList } from '../shared/icons';
import { showsTargets } from './routineDraft';
import { ROUTINES_PATH } from './routineRoutes';
import { useOpenBuilder } from './useOpenBuilder';
import { useRoutineStart } from './useRoutineStart';

// A routine's own page (the routines list hand-off, phase 1): up to four drawings, the name, the meta
// line, who it comes from, then the steps as Warm-up, Workout (boxed, "Repeats 3 times") and Cool-down.
// A bar at the bottom holds Start and Edit (Your targets for someone following a family routine
// somebody else manages, on a timed routine only), and nothing to start for someone who can only look.
//
// It reads the routine from the list this device already holds (useRoutines), never a request of its
// own, so it opens offline and after a reload exactly as the list last read it: one code path in every
// mode. A list that has never been on this device says so, like the Routines tab
// (resilience.md's register: keyed on the read's state, never on connectivity).
//
// Opened from a card on the Routines tab or the Log page; `location.state.from` names which, for the
// back link. Back is the browser's (useGoBack), so the list comes back where it was left
// (routinePageNav.js).
export default function RoutinePage() {
  const { routineId: idParam } = useParams();
  const location = useLocation();
  const fromLog = location.state?.from === 'log';
  const goBack = useGoBack(fromLog ? '/app/log' : ROUTINES_PATH);
  const { activePersonId } = useAppState();
  const { account } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { routines, loading, unavailable, isFetching, updatedAt } = useRoutines(activePersonId);
  const { exercises: catalog } = useExercises();
  const exerciseById = useMemo(() => new Map((catalog ?? []).map((e) => [e.id, e])), [catalog]);
  const { openBuilder } = useOpenBuilder(routines);
  const { startRoutine, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  const routine = routines.find((r) => String(r.id) === String(idParam)) ?? null;

  // A list scrolled down would otherwise open this page part way down it.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [idParam]);

  return (
    <div className="routine-page">
      <BackLink onClick={goBack}>{fromLog ? '← Log' : '← My routines'}</BackLink>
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
          <PageBody routine={routine} exerciseById={exerciseById} familyWord={capitalize(accountVocab(account?.vocab).group)} />
          <PageBar
            routine={routine}
            personId={activePersonId}
            canWrite={canWritePerson(activePersonId)}
            familyAccess={hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES)}
            onStart={() => startRoutine(routine)}
            onEdit={() => openBuilder(routine.id)}
          />
        </>
      )}
      {whoSheet}
    </div>
  );
}

function PageBody({ routine, exerciseById, familyWord }) {
  const timed = isTimedRoutine(routine);
  const who = routineWho(routine);
  // Each exercise once, in play order, for the strip at the top.
  const strip = [];
  for (const step of routine.exercises) {
    if (strip.length >= 4) break;
    if (!strip.some((s) => s.exerciseId === step.exerciseId)) strip.push(step);
  }

  return (
    <>
      {strip.length > 0 && (
        <div className="routine-page-strip" aria-hidden="true">
          {strip.map((s) => (
            <ExerciseThumb key={s.exerciseId} exercise={exerciseById.get(s.exerciseId) ?? { name: s.exerciseName }} />
          ))}
        </div>
      )}
      <h1 className="routine-page-title">{routine.name}</h1>
      {(routine.family === true || timed) && (
        <div className="routine-card-tags">
          {routine.family === true && <span className="routine-tag">{familyWord}</span>}
          {timed && <span className="routine-tag">Timed</span>}
        </div>
      )}
      <div className="routine-page-meta">{routineMeta(routine)}</div>
      {who && <div className="routine-page-who">{who}</div>}
      <Steps routine={routine} exerciseById={exerciseById} />
    </>
  );
}

// Sections and rounds only on a timed routine: on a standard one they are not played (Nate, Dec 13),
// so its steps are one list, names only.
function Steps({ routine, exerciseById }) {
  const timed = isTimedRoutine(routine);
  if (!timed || !hasSections(routine)) {
    return (
      <section className="routine-page-steps" aria-label="Steps">
        <StepList steps={routine.exercises} timed={timed} exerciseById={exerciseById} />
      </section>
    );
  }
  const rounds = roundsOf(routine);
  return (
    <div className="routine-page-steps">
      {SECTIONS.map((section) => {
        const steps = routine.exercises.filter((s) => sectionOf(s) === section);
        if (steps.length === 0) return null;
        const repeats = section === MAIN && rounds > 1;
        return (
          <section key={section} aria-label={SECTION_NAMES[section]} className={repeats ? 'routine-page-repeats' : undefined}>
            <h2 className="routine-page-section">
              {SECTION_NAMES[section]}
              {repeats && <span>{`Repeats ${rounds} times`}</span>}
            </h2>
            <StepList steps={steps} timed exerciseById={exerciseById} />
          </section>
        );
      })}
    </div>
  );
}

function StepList({ steps, timed, exerciseById }) {
  return (
    <ol className="routine-page-list">
      {steps.map((step, i) => (
        <li key={step.id ?? `${step.exerciseId}-${i}`}>
          <ExerciseThumb exercise={exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }} />
          <span className="routine-page-step-name">{step.exerciseName}</span>
          {timed && <span className="routine-page-step-time">{stepTime(step)}</span>}
        </li>
      ))}
    </ol>
  );
}

// "0:40" for a countdown with a time, else "Until done" (an Until done step, or a countdown with no
// time yet, which plays as Until done).
function stepTime(step) {
  return step.stepMode === COUNTDOWN && step.durationSeconds > 0 ? formatRestTime(step.durationSeconds) : 'Until done';
}

// The bottom bar, in the page's flow and stuck above the session bar (--bottom-bar-height, which the
// session bar sets while it is on screen), full width, at the height of the old Start routine button.
function PageBar({ routine, personId, canWrite, familyAccess, onStart, onEdit }) {
  if (!canWrite) {
    return (
      <div className="routine-page-bar">
        <span className="routine-card-viewonly">View only</span>
      </div>
    );
  }
  const editable = routine.editable !== false;
  const targets = !editable && familyAccess && showsTargets(routine);
  return (
    <div className="routine-page-bar">
      <Button variant="primary" onClick={onStart} aria-label={`Start ${routine.name}`} style={{ flex: 1 }}>
        Start
      </Button>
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
