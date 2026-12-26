import { useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { useRoutines } from '../../hooks/useRoutines';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { formatRestTime } from '../../utils/datetime';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { routineFacts, routineMeta, routineMetaExtra, routineWho } from '../../utils/routineCard';
import { COUNTDOWN, MAIN, SECTIONS, SECTION_NAMES, hasSections, isTimedRoutine, roundsOf, sectionOf } from '../../utils/timedSteps';
import BackLink, { ForwardLink } from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import ExerciseThumb from '../shared/ExerciseThumb';
import HuddleMark from '../shared/HuddleMark';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import RefreshIndicator from '../shared/RefreshIndicator';
import SectionLabel from '../shared/SectionLabel';
import Skeleton from '../shared/Skeleton';
import { IconChevronRight, IconClipboardList, IconLock, IconShare } from '../shared/icons';
import { useQueryClient } from '@tanstack/react-query';
import { alternativesLine, hasAlternatives, stepOptions, writtenStep } from '../../utils/stepAlternatives';
import { keepStepChoice } from '../../lib/stepChoice';
import { ExerciseOptions } from '../swap/ExerciseOptions';
import Modal from '../shared/Modal';
import RoutineDrawings from './RoutineDrawings';
import RoutineUpdateLine from './RoutineUpdate';
import ShareSheet from './ShareSheet';
import { ROUTINES_PATH } from './routineRoutes';
import { haveSeenAlternatives, markAlternativesSeen } from './alternativesSeen';
import { useOpenBuilder } from './useOpenBuilder';
import { useRoutineStart } from './useRoutineStart';

// A routine's own page (the routines list hand-off, phase 1): up to four drawings, the name, the meta
// line, who it comes from, then the steps as Warm-up, Workout (boxed, "Repeats 3 times") and Cool-down.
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
// (RoutineDto.canShare; Stop sharing is in the sheet). Nate, Dec 23.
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
  const { account, people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { routines, loading, unavailable, isFetching, updatedAt } = useRoutines(activePersonId);
  const { exercises: catalog } = useExercises();
  const exerciseById = useMemo(() => new Map((catalog ?? []).map((e) => [e.id, e])), [catalog]);
  const { openBuilder } = useOpenBuilder(routines);
  const { startRoutine, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  const timedPlay = useTimedPlay();
  const { showToast } = useUI();
  const queryClient = useQueryClient();
  const [sharing, setSharing] = useState(false);
  const routine = routines.find((r) => String(r.id) === String(idParam)) ?? null;
  // The routine this phone's player already holds: the page opens it, as the card's row does, and
  // never starts it over (Duet, Dec 16).
  const inPlayer =
    routine != null &&
    timedPlay.run != null &&
    String(timedPlay.run.routineId) === String(routine.id) &&
    timedPlay.includes(activePersonId);

  // A list scrolled down would otherwise open this page part way down it.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [idParam]);

  return (
    <div className="routine-page">
      <BackLink
        onClick={goBack}
        aside={
          routine?.canShare === true && (
            <OfflineDisabledWrap message="Sharing a routine needs a connection.">
              <ForwardLink onClick={() => setSharing(true)}>
                <IconShare size={18} />
                {routine.shareCode ? 'Share link' : 'Share'}
              </ForwardLink>
            </OfflineDisabledWrap>
          )
        }
      >
        {fromLog ? '← Log' : '← Routines'}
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
            familyWord={capitalize(accountVocab(account?.vocab).group)}
            notice={<RoutineUpdateLine routine={routine} personId={activePersonId} />}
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
            onStart={() => startRoutine(routine)}
            onOpenPlayer={inPlayer ? timedPlay.openPlayer : null}
            onEdit={() => openBuilder(routine.id)}
          />
        </>
      )}
      {sharing && routine && (
        <ShareSheet
          routine={routine}
          personId={activePersonId}
          onClose={(how) => {
            setSharing(false);
            if (how === 'stopped') showToast('Link turned off.');
          }}
        />
      )}
      {whoSheet}
    </div>
  );
}

// Exported for the shared routine page (SharedRoutinePage), which draws the same body with "Shared by
// Pat S." in the who line.
export function PageBody({ routine, exerciseById, familyWord = 'Family', sharedBy = null, cover = false, coverLogo = null, notice = null, onChoose = null }) {
  const timed = isTimedRoutine(routine);
  const who = sharedBy ? `Shared by ${sharedBy}` : routineWho(routine);

  if (cover) {
    // A shared link's page (Duet loop 4), on the dark brand cover (Duet loop 5, N12, option 3): cream
    // drawing tiles, the name, who it is by (Huddle's own mark for Huddle's routines), and one plain
    // facts line with the length in amber, no pill shapes. The steps are the routine page's own.
    const facts = routineFacts(routine, exerciseById, { full: true });
    const byHuddle = (sharedBy ?? '').trim().toLowerCase() === 'huddle';
    return (
      <>
        <div className="shared-cover">
          {coverLogo}
          {routine.exercises.length > 0 && (
            <div className="shared-cover-drawings" aria-hidden="true">
              <RoutineDrawings routine={routine} exerciseById={exerciseById} limit={4} />
            </div>
          )}
          <h1 className="routine-page-title shared-cover-title">{routine.name}</h1>
          {who && (
            <div className="shared-by">
              {byHuddle ? (
                <HuddleMark size={18} hairline="transparent" />
              ) : (
                <span className="shared-by-initial" aria-hidden="true">{(sharedBy ?? '?').charAt(0)}</span>
              )}
              {/* Its own element, so the words are one text ("Shared by Pat"), not "PShared by Pat". */}
              <span>{byHuddle ? 'By Huddle' : who}</span>
            </div>
          )}
          <p className="shared-cover-facts">
            <span className="shared-cover-lead">{facts.lead}</span>
            {facts.rest.map((fact) => ` · ${fact}`).join('')}
          </p>
        </div>
        {/* Under the dark cover the list needs a heading of its own (Duet loop 5, round 2). */}
        {routine.exercises.length > 0 && (
          <SectionLabel as="h2" className="shared-steps-label">
            Exercises
          </SectionLabel>
        )}
        <Steps routine={routine} exerciseById={exerciseById} shared />
      </>
    );
  }
  const extra = routineMetaExtra(routine);

  return (
    <>
      {/* The card's drawings, the first four (initials for your own exercises, as on the card; Duet,
          round 1). Hidden from a screen reader: the steps below name every exercise. */}
      {routine.exercises.length > 0 && (
        <div className="routine-page-strip" aria-hidden="true">
          <RoutineDrawings routine={routine} exerciseById={exerciseById} limit={4} />
        </div>
      )}
      <h1 className="routine-page-title">{routine.name}</h1>
      <div className="routine-card-tags">
        {routine.family === true && <span className="routine-tag">{familyWord}</span>}
        <span className="routine-tag">{timed ? 'Timed' : 'Self-paced'}</span>
      </div>
      <div className="routine-page-meta">{routineMeta(routine)}</div>
      {/* The untimed steps and rests until ready, on a smaller second line (N22). */}
      {extra && <div className="routine-page-meta-extra">{extra}</div>}
      {who && <div className="routine-page-who">{who}</div>}
      {notice}
      <Steps routine={routine} exerciseById={exerciseById} onChoose={onChoose} />
    </>
  );
}

// Sections and rounds only on a timed routine: on a standard one they are not played (Nate, Dec 13),
// so its steps are one list, names only.
//
// A step with alternatives is a button, to its sheet: choosing yours (`onChoose`), or only looking, on a
// routine shared with you (`shared`) and on one of somebody you can't log for.
function Steps({ routine, exerciseById, onChoose = null, shared = false }) {
  const timed = isTimedRoutine(routine);
  const [openId, setOpenId] = useState(null);
  const [seen, setSeen] = useState(() => haveSeenAlternatives(routine.id));
  const open = (step) => {
    setOpenId(step.id);
    if (shared) return;
    markAlternativesSeen(routine.id);
    setSeen(true);
  };
  const opened = openId == null ? null : routine.exercises.find((s) => s.id === openId);
  const line = alternativesHint(routine, { shared, seen, canChoose: onChoose != null });
  const around = (
    <>
      {opened && (
        <AlternativesSheet
          step={opened}
          exerciseById={exerciseById}
          shared={shared}
          onChoose={onChoose && ((exercise) => {
            onChoose(opened, exercise);
            setOpenId(null);
          })}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
  if (!timed || !hasSections(routine)) {
    return (
      <section className="routine-page-steps" aria-label="Steps">
        {line && <p className="routine-page-alternatives">{line}</p>}
        <StepList steps={routine.exercises} timed={timed} exerciseById={exerciseById} onOpen={open} />
        {around}
      </section>
    );
  }
  const rounds = roundsOf(routine);
  return (
    <div className="routine-page-steps">
      {line && <p className="routine-page-alternatives">{line}</p>}
      {around}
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
            <StepList steps={steps} timed exerciseById={exerciseById} onOpen={open} />
          </section>
        );
      })}
    </div>
  );
}

// How many exercises have alternatives. On your own routine until you have opened one, or chosen.
function alternativesHint(routine, { shared, seen, canChoose }) {
  const count = routine.exercises.filter(hasAlternatives).length;
  if (count === 0) return null;
  if (shared) return `${count} ${count === 1 ? 'has' : 'have'} alternatives. Choose yours after you add it.`;
  if (!canChoose || seen || routine.exercises.some((step) => step.insteadOf)) return null;
  return count === 1
    ? '1 exercise has alternatives. Tap it to choose yours.'
    : `${count} exercises have alternatives. Tap one to choose yours.`;
}

function AlternativesSheet({ step, exerciseById, shared, onChoose, onClose }) {
  const written = writtenStep(step);
  return (
    <Modal
      align="bottom"
      width={480}
      title={onChoose ? 'Which one will you do?' : written.exerciseName}
      onClose={onClose}
      initialFocus="dialog"
    >
      {(onChoose || shared) && (
        <p className="exercise-options-hint">{onChoose ? 'Used every time, until you change it.' : 'Add the routine, then choose the one you do.'}</p>
      )}
      <ExerciseOptions
        label={written.exerciseName}
        options={stepOptions(step)}
        value={step.exerciseId}
        onPick={onChoose}
        exerciseOf={(id) => exerciseById.get(id)}
        detailOf={(option) => (option.own ? 'The routine\u2019s exercise' : null)}
      />
    </Modal>
  );
}

function StepList({ steps, timed, exerciseById, onOpen }) {
  return (
    <ol className="routine-page-list">
      {steps.map((step, i) => (
        <li key={step.id ?? `${step.exerciseId}-${i}`}>
          <StepRow step={step} onOpen={onOpen}>
            <ExerciseThumb exercise={exerciseById.get(step.exerciseId) ?? { name: step.exerciseName }} />
            <span className="routine-page-step-name">
              {step.exerciseName}
              {stepLine(step) && <span className="routine-page-step-or">{stepLine(step)}</span>}
            </span>
            {timed && <span className="routine-page-step-time">{stepTime(step)}</span>}
          </StepRow>
          {/* The step note (Duet loop 3, S1): a quiet secondary line, as in the builder, running the
              full width UNDER the step's row (round 1: beside the time it squeezed to a sliver at
              320px). Its line breaks are kept. Your own routine and a shared one alike. */}
          {step.note && <p className="routine-step-setting-line routine-page-step-note">{step.note}</p>}
        </li>
      ))}
    </ol>
  );
}

// What else there is to a step, under its name: what they do instead of, or what they could.
function stepLine(step) {
  return step.insteadOf ? `Instead of ${step.insteadOf.exerciseName}` : alternativesLine(step);
}

// A button only where there is something to choose. One they do instead without it being an alternative
// (picked from all exercises) opens too: it is the way back.
function StepRow({ step, onOpen, children }) {
  if (!hasAlternatives(step) && !step.insteadOf) return <div className="routine-page-step-row">{children}</div>;
  return (
    <button type="button" className="routine-page-step-row routine-page-step-open pressable" onClick={() => onOpen(step)}>
      {children}
      <IconChevronRight size={18} className="routine-page-step-chevron" />
    </button>
  );
}

// "0:40" for a countdown with a time, else "Until done" (an Until done step, or a countdown with no
// time yet, which plays as Until done).
function stepTime(step) {
  return step.stepMode === COUNTDOWN && step.durationSeconds > 0 ? formatRestTime(step.durationSeconds) : 'Until done';
}

// The bottom bar, in the page's flow and stuck above the session bar (--bottom-bar-height, which the
// session bar sets while it is on screen), full width, at the height of the old Start routine button.
function PageBar({ routine, personId, canWrite, ownerName, familyAccess, onStart, onOpenPlayer, onEdit }) {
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
      {onOpenPlayer ? (
        <Button variant="primary" onClick={onOpenPlayer} style={{ flex: 1 }}>
          Open in the player
        </Button>
      ) : (
        <Button variant="primary" onClick={onStart} aria-label={`Start ${routine.name}`} style={{ flex: 1 }}>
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
