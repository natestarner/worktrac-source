import { useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { usePlayClock, useTimedPlay } from '../../context/TimedPlayContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { exerciseVideo } from '../../utils/exerciseVideo';
import { newId } from '../../utils/id';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import { isSessionEnded } from '../../lib/endedSessions';
import { resultsFor, SEGMENT, viewOf } from '../../utils/timedPlay';
import { formatRestTime } from '../../utils/datetime';
import { LOG_PATH } from '../log/searchRoute';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import ExerciseVideoSheet from '../exercise/ExerciseVideoSheet';
import {
  IconChevronDown,
  IconLock,
  IconPause,
  IconPlay,
  IconPlus,
  IconSkipBack,
  IconSkipForward,
  IconUsers,
} from '../shared/icons';
import { barDetail, clockCaption, clockText, nowTitle, routineLeftText, stepCountText, targetText } from './playText';

// The timed routine player (phase 4): a full screen, like the routine builder, with the app's chrome
// hidden (AppShell treats the play route as a full page). It draws the run TimedPlayContext holds and
// sends taps back to it; the clock is wall-clock (utils/timedPlay.js), so nothing here counts.
//
// Leaving it -- the chevron, Back, a tab -- never stops anything: the run plays on, the playing bar
// (SessionBar) carries it, and tapping the bar comes back here. There is one way to stop, End, and it
// asks once.
//
// One code path in every connectivity mode: nothing here touches the network (the how-to video is the
// video sheet's own, with its own offline line on resilience.md's register).

const HOLD_TO_UNLOCK_MS = 800;
const RING_RADIUS = 46;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export default function TimedPlayer() {
  const play = useTimedPlay();
  if (!play.ready) return null;
  // Nothing on this device to play (a link, a run already saved): the Log page.
  if (!play.run) return <Navigate to={LOG_PATH} replace />;
  return play.run.status === 'review' ? <RunOver /> : <Playing />;
}

function usePeopleNames() {
  const { people } = useAuth();
  return useMemo(() => {
    const names = {};
    for (const p of people ?? []) names[String(p.id)] = p.name;
    return names;
  }, [people]);
}

function Playing() {
  const play = useTimedPlay();
  const { run } = play;
  const now = usePlayClock();
  const view = viewOf(run, now);
  const goBack = useGoBack();
  const names = usePeopleNames();
  const { openConfirm } = useUI();
  const { exercises } = useExercises();
  const [locked, setLocked] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [videoFor, setVideoFor] = useState(null);

  const catalogById = useMemo(() => new Map(exercises.map((e) => [String(e.id), e])), [exercises]);
  const nextRow = view.nextStep ? catalogById.get(String(view.nextStep.exerciseId)) : null;
  const nextVideo = exerciseVideo(nextRow);

  const onStep = view.kind === SEGMENT.STEP;
  const people = view.people;
  const together = run.people.length > 1;
  // The step whose targets are shown: the one under way, or (getting ready, resting) the one coming.
  const shownStep = onStep ? view.step : view.nextStep;

  function askToEnd() {
    openConfirm('Steps you did are kept for the review. Nothing is saved until you save it.', play.end, {
      title: `End ${run.routineName ?? 'this routine'}?`,
      confirmLabel: 'End',
      destructive: true,
    });
  }

  const ringProgress = view.progress ?? 0;
  const routineProgress = Math.min(1, (view.segIndex + (view.progress ?? 0)) / view.segmentCount);

  return (
    <section className="player" aria-label="Routine player">
      <div className="player-top">
        <IconButton icon={IconChevronDown} label="Minimize player" onClick={goBack} size={22} />
        <div className="player-heading">
          <span className="player-routine-name">{run.routineName ?? 'Routine'}</span>
          <span className="player-step-count">{stepCountText(view)}</span>
        </div>
        {!locked && together && (
          <IconButton icon={IconUsers} label="Who's in it" onClick={() => setShowPeople(true)} />
        )}
        {!locked && <IconButton icon={IconLock} label="Lock controls" onClick={() => setLocked(true)} />}
        {!locked && (
          <Button variant="ghost" size="sm" onClick={askToEnd}>
            End
          </Button>
        )}
      </div>

      <div className="player-routine-bar" aria-hidden="true">
        <div className="player-routine-fill" style={{ width: `${routineProgress * 100}%` }} />
      </div>
      <p className="player-routine-left">{routineLeftText(view)}</p>

      <div className={`player-stage player-stage--${view.kind}`}>
        <h2 className="player-now">{nowTitle(view)}</h2>
        <div className="player-ring">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle className="player-ring-track" cx="50" cy="50" r={RING_RADIUS} />
            {!view.waits && (
              <circle
                className="player-ring-fill"
                cx="50"
                cy="50"
                r={RING_RADIUS}
                strokeDasharray={RING_LENGTH}
                strokeDashoffset={RING_LENGTH * ringProgress}
              />
            )}
          </svg>
          <div className="player-clock">
            {/* The number changes every second: deliberately not a live region (it would talk over
                the whole step). The step change is what a screen reader hears, through the heading. */}
            <span className="player-clock-time" role="timer" aria-label={`${nowTitle(view)}, ${barDetail(view)}`}>
              {clockText(view)}
            </span>
            <span className="player-clock-caption">{view.paused ? 'Paused' : clockCaption(view)}</span>
          </div>
        </div>

        {shownStep && (
          <ul className="player-targets" aria-label={onStep ? 'Targets' : 'Targets for the next step'}>
            {people.map((personId) => {
              const target = targetText(shownStep.targets?.[personId]);
              if (!together && !target) return null;
              return (
                <li key={personId}>
                  {together && <span className="player-target-who">{names[String(personId)] ?? 'Someone'}</span>}
                  <span>{target ?? 'No target'}</span>
                </li>
              );
            })}
          </ul>
        )}
        {onStep && view.step?.note && <p className="player-note">{view.step.note}</p>}

        {onStep && view.waits && !locked && (
          <Button variant="primary" size="lg" onClick={play.done} className="player-done">
            Done
          </Button>
        )}
      </div>

      {view.nextStep && (
        <div className="player-next">
          <ExerciseThumb exercise={nextRow ?? { id: view.nextStep.exerciseId }} />
          <div className="player-next-text">
            <span className="player-next-label">Up next</span>
            <span className="player-next-name">{view.nextStep.exerciseName}</span>
          </div>
          {nextVideo && (
            <IconButton
              icon={IconPlay}
              label="Show how-to video"
              onClick={() => setVideoFor({ name: view.nextStep.exerciseName, video: nextVideo, own: !nextRow?.isGlobal })}
            />
          )}
        </div>
      )}

      {locked ? (
        <HoldToUnlock onUnlock={() => setLocked(false)} />
      ) : (
        <div className="player-controls">
          <IconButton icon={IconSkipBack} label="Back" onClick={play.back} size={24} />
          <button
            type="button"
            className="player-pause pressable"
            aria-label={view.paused ? 'Resume' : 'Pause'}
            onClick={play.togglePause}
          >
            {view.paused ? <IconPlay size={30} /> : <IconPause size={30} />}
          </button>
          <IconButton icon={IconSkipForward} label="Skip" onClick={play.skip} size={24} />
          <button
            type="button"
            className="player-add-time pressable"
            onClick={play.addTime}
            disabled={view.waits}
            aria-label="Add 30 seconds"
          >
            +30s
          </button>
        </div>
      )}

      {showPeople && <PeopleSheet onClose={() => setShowPeople(false)} />}
      {videoFor && (
        <ExerciseVideoSheet
          exerciseName={videoFor.name}
          video={videoFor.video}
          ownExercise={videoFor.own}
          onClose={() => setVideoFor(null)}
        />
      )}
    </section>
  );
}

// Locked: one control, held to undo. A pocket or a sweaty forearm can't tap through it. A keyboard's
// Enter unlocks at once: it is never an accident.
function HoldToUnlock({ onUnlock }) {
  const timer = useRef(null);
  const [holding, setHolding] = useState(false);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  return (
    <div className="player-controls player-controls--locked">
      <button
        type="button"
        className={`player-unlock pressable${holding ? ' player-unlock--holding' : ''}`}
        onPointerDown={() => {
          setHolding(true);
          timer.current = setTimeout(() => {
            timer.current = null;
            setHolding(false);
            onUnlock();
          }, HOLD_TO_UNLOCK_MS);
        }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onClick={(e) => {
          if (e.detail === 0) onUnlock();
        }}
      >
        <IconLock size={18} />
        Hold to unlock
      </button>
    </div>
  );
}

// Who is in the run (a family run): drop someone out, or bring someone in, from the step on screen.
function PeopleSheet({ onClose }) {
  const play = useTimedPlay();
  const { people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { startRoutine, activeRoutinesByPerson } = useAppState();
  const inRun = new Set(play.run.people.filter((p) => p.to == null).map((p) => String(p.personId)));
  const pickable = (people ?? []).filter((p) => canWritePerson(p.id));
  const stillIn = pickable.filter((p) => inRun.has(String(p.id)));

  function add(person) {
    const existing = play.run.people.find((p) => String(p.personId) === String(person.id));
    const groupKey = play.run.people[0]?.groupKey ?? null;
    const runKey = existing?.runKey ?? newId();
    // Whether a workout is already under way for them, as useRoutineStart asks it.
    const session = queryClient.getQueryData(queryKeys.liveSession(person.id));
    const freshWorkout = existing?.freshWorkout ?? !(session && !isSessionEnded(person.id, session.id));
    if (!existing) {
      // Their own run in their own slice, in the same group, as if they had been ticked at Start.
      startRoutine(play.run.routineId, {
        routineName: play.run.routineName,
        freshWorkout,
        key: runKey,
        personId: person.id,
        startedAt: new Date(play.run.startedAt).toISOString(),
        groupKey,
      });
    }
    play.addPerson({ personId: person.id, runKey, groupKey, freshWorkout });
  }

  return (
    <Modal title="Who's in it" onClose={onClose} align="bottom" width={420}>
      <ul className="player-people">
        {pickable.map((person) => {
          const isIn = inRun.has(String(person.id));
          const busy = !isIn && activeRoutinesByPerson?.[person.id];
          return (
            <li key={person.id}>
              <span>{person.name}</span>
              {isIn ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={stillIn.length <= 1}
                  onClick={() => play.removePerson(person.id)}
                  aria-label={`Drop ${person.name} out`}
                >
                  Drop out
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!!busy}
                  onClick={() => add(person)}
                  aria-label={`Bring ${person.name} in`}
                >
                  <IconPlus size={14} /> Join
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="player-people-hint">Joining counts from the step on screen. Dropping out keeps the steps done.</p>
    </Modal>
  );
}

// The run is over and waits for its review. Phase 5 makes this the review (each person's steps, then
// Save); until then it says what happened and offers the two ways to leave it.
function RunOver() {
  const play = useTimedPlay();
  const { run } = play;
  const names = usePeopleNames();
  const goBack = useGoBack();
  const { endRoutineFor } = useAppState();
  const { openConfirm } = useUI();

  function discard() {
    openConfirm('Nothing from this routine will be saved.', () => {
      for (const p of run.people) endRoutineFor(p.personId, p.runKey);
      play.clear();
    }, { title: 'Discard this routine?', confirmLabel: 'Discard', destructive: true });
  }

  return (
    <section className="player player--over" aria-label="Routine player">
      <div className="player-top">
        <IconButton icon={IconChevronDown} label="Minimize player" onClick={goBack} size={22} />
        <div className="player-heading">
          <span className="player-routine-name">{run.routineName ?? 'Routine'}</span>
          <span className="player-step-count">Complete</span>
        </div>
      </div>
      {run.people.map((person) => (
        <div key={person.personId} className="player-over-person">
          {run.people.length > 1 && <h2>{names[String(person.personId)] ?? 'Someone'}</h2>}
          <ul>
            {resultsFor(run, person.personId).map(({ index, step, result }) => (
              <li key={index}>
                <span>{step.exerciseName}</span>
                <span className="player-over-result">
                  {result && !result.skipped ? formatRestTime(result.seconds) : 'Skipped'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="player-over-actions">
        <Button variant="secondary" onClick={goBack}>
          Not now
        </Button>
        <Button variant="danger" onClick={discard}>
          Discard
        </Button>
      </div>
    </section>
  );
}
