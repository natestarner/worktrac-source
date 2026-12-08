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
import { SEGMENT, viewOf } from '../../utils/timedPlay';
import { LOG_PATH } from '../log/searchRoute';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import ExerciseVideoSheet from '../exercise/ExerciseVideoSheet';
import TimedReview from './TimedReview';
import {
  IconCheck,
  IconChevronRight,
  IconLock,
  IconMinimize,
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
// Leaving it -- the minimize button, Back, a tab -- never stops anything: the run plays on, the playing bar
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
  return play.run.status === 'review' ? <TimedReview /> : <Playing />;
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
  const rowOf = (step) => (step ? (catalogById.get(String(step.exerciseId)) ?? { id: step.exerciseId }) : null);

  const onStep = view.kind === SEGMENT.STEP;
  const together = run.people.length > 1;
  // The exercise this moment is about: the one under way, or (getting ready, resting) the one coming.
  const focusStep = onStep ? view.step : view.nextStep;
  const focusRow = rowOf(focusStep);
  const focusVideo = exerciseVideo(focusRow);
  const next = nextAction(view);
  const nextRow = rowOf(view.nextStep);

  function askToEnd() {
    openConfirm('Steps you did are kept for the review. Nothing is saved until you save it.', play.end, {
      title: `End ${run.routineName ?? 'this routine'}?`,
      confirmLabel: 'End',
      destructive: true,
    });
  }

  function showVideo() {
    setVideoFor({ name: focusStep.exerciseName, video: focusVideo, own: !focusRow?.isGlobal });
  }

  const ringProgress = view.progress ?? 0;
  const routineProgress = Math.min(1, (view.segIndex + (view.progress ?? 0)) / view.segmentCount);
  // Targets are the step's, so only while a step is under way (Nate, Dec 7: none on the get-ready).
  // Someone with no target is left off; with nobody to show there is no list at all.
  const targets = onStep
    ? view.people
        .map((personId) => ({ personId, text: targetText(view.step?.targets?.[personId]) }))
        .filter((t) => t.text)
    : [];

  return (
    <section
      className={`player${view.paused ? ' player--paused' : ''}${locked ? ' player--locked' : ''}`}
      aria-label="Routine player"
    >
      <header className="player-top">
        <div className="player-top-side">
          {!locked && (
            <Button variant="ghost" size="sm" className="player-end" onClick={askToEnd}>
              End
            </Button>
          )}
        </div>
        <div className="player-heading">
          <span className="player-routine-name">{run.routineName ?? 'Routine'}</span>
          <span className="player-step-count">
            <span>{stepCountText(view)}</span> · <span>{routineLeftText(view)}</span>
          </span>
        </div>
        <div className="player-top-side player-top-side--end">
          {!locked && together && (
            <IconButton icon={IconUsers} label="Who's working out" onClick={() => setShowPeople(true)} size={20} />
          )}
          <IconButton icon={IconMinimize} label="Minimize player" onClick={goBack} size={20} />
        </div>
      </header>

      <div className="player-routine-bar" aria-hidden="true">
        <div className="player-routine-fill" style={{ width: `${routineProgress * 100}%` }} />
      </div>

      <div className={`player-stage player-stage--${view.kind}`}>
        <div className="player-now">
          {onStep ? (
            <>
              <ExerciseThumb exercise={focusRow} />
              <h2 className="player-now-name">{nowTitle(view)}</h2>
              {focusVideo && !locked && <IconButton icon={IconPlay} label="Show how-to video" onClick={showVideo} />}
            </>
          ) : (
            <>
              <h2 className="player-now-name player-now-name--phase">{nowTitle(view)}</h2>
              {/* What comes next is the bar below; its how-to is here, since the bar is a button. */}
              {focusVideo && !locked && (
                <Button variant="ghost" size="sm" onClick={showVideo} aria-label="Show how-to video" className="player-now-video">
                  <IconPlay size={14} /> How-to video
                </Button>
              )}
            </>
          )}
        </div>

        <div className="player-ring-wrap">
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
        </div>

        {targets.length > 0 && (
          <ul className="player-targets" aria-label="Targets">
            {targets.map(({ personId, text }) => (
              <li key={personId}>
                {together && <span className="player-target-who">{names[String(personId)] ?? 'Someone'}</span>}
                <span className="player-target-value">{text}</span>
              </li>
            ))}
          </ul>
        )}
        {onStep && view.step?.note && <p className="player-note">{view.step.note}</p>}
      </div>

      {/* What comes next, and the way there: "Skip to" on a timed step, "Done, continue to" on one
          that waits for Done (Nate, Dec 7: a bare Done read as maybe the whole routine). The one
          button that says where a tap goes. Locked, it only shows what is next. */}
      <NextBar
        label={next.label}
        name={view.nextStep?.exerciseName ?? 'Finish routine'}
        row={nextRow}
        primary={next.primary}
        disabled={locked}
        onClick={next.act === 'done' ? play.done : play.skip}
      />

      {locked ? (
        <HoldToUnlock onUnlock={() => setLocked(false)} />
      ) : (
        <div className="player-controls">
          <PlayerControl icon={IconLock} label="Lock controls" caption="Lock" onClick={() => setLocked(true)} />
          <PlayerControl icon={IconSkipBack} label="Back" caption="Back" onClick={play.back} />
          <button
            type="button"
            className="player-pause pressable"
            aria-label={view.paused ? 'Resume' : 'Pause'}
            onClick={play.togglePause}
          >
            {view.paused ? <IconPlay size={30} /> : <IconPause size={30} />}
          </button>
          <PlayerControl icon={IconSkipForward} label="Skip step" caption="Skip" onClick={play.skip} />
          <PlayerControl
            text="+30"
            label="Add time, 30 seconds"
            caption="Add time"
            onClick={play.addTime}
            disabled={view.waits}
          />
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

// The next bar's words and what its tap does. Getting ready or resting, it starts the next step now;
// on a timed step it skips there; on a step that waits, it is the Done (the time counts).
function nextAction(view) {
  if (view.kind === SEGMENT.READY) return { label: 'Start now', act: 'skip' };
  if (view.kind === SEGMENT.REST) return { label: 'Skip rest', act: 'skip' };
  if (view.waits) return { label: view.nextStep ? 'Done, continue to' : 'Done', act: 'done', primary: true };
  return { label: 'Skip to', act: 'skip' };
}

function NextBar({ label, name, row, primary, disabled, onClick }) {
  const body = (
    <>
      {row ? (
        <ExerciseThumb exercise={row} />
      ) : (
        <span className="player-next-finish" aria-hidden="true">
          <IconCheck size={24} />
        </span>
      )}
      <span className="player-next-text">
        <span className="player-next-label">{label}</span>
        <span className="player-next-name">{name}</span>
      </span>
      {!disabled && <IconChevronRight size={20} />}
    </>
  );
  if (disabled) {
    return <div className="player-next player-next--static">{body}</div>;
  }
  return (
    <button
      type="button"
      className={`player-next pressable${primary ? ' player-next--primary' : ''}`}
      onClick={onClick}
      aria-label={`${label} ${name}`}
    >
      {body}
    </button>
  );
}

// A transport control: an icon (or short text) over a caption, so each one says what it does.
function PlayerControl({ icon: Icon, text, label, caption, onClick, disabled = false }) {
  return (
    <button type="button" className="player-control pressable" aria-label={label} onClick={onClick} disabled={disabled}>
      <span className="player-control-glyph">{Icon ? <Icon size={22} /> : text}</span>
      <span className="player-control-caption" aria-hidden="true">
        {caption}
      </span>
    </button>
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
      <p className="player-locked-note">Controls are locked so a pocket can&rsquo;t tap them. The timer keeps going.</p>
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
    <Modal title="Who's working out?" onClose={onClose} align="bottom" width={420}>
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
