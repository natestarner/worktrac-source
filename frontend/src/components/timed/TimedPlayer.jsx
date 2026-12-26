import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { formatRestTime } from '../../utils/datetime';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import { isSessionEnded } from '../../lib/endedSessions';
import { SEGMENT, end, nothingDone, roundsDone, viewOf, wasSkipped } from '../../utils/timedPlay';
import { COOLDOWN, MAIN, SECTION_NAMES, WARMUP, hasSections, restAfter, sectionOf } from '../../utils/timedSteps';
import { sameTarget, targetSetParts } from '../../utils/formatSet';
import { LOG_PATH } from '../log/searchRoute';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import ProgressBadge from '../shared/ProgressBadge';
import { RoundRestLine, RoutineSection } from '../routines/RoutineParts';
import ExerciseVideoSheet from '../exercise/ExerciseVideoSheet';
import TimedReview from './TimedReview';
import { usePutAwayRun } from './usePutAwayRun';
import { reviewLines, reviewRows } from '../../utils/timedReview';
import {
  IconCheck,
  IconChevronDown,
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
import {
  allChecked,
  barDetail,
  clockCaption,
  clockText,
  leftShortText,
  metaText,
  nextLine,
  nowTitle,
  stepLengthText,
  targetText,
} from './playText';
import PersonCircle from '../shared/PersonCircle';
import { animate, usePlayPeople } from './playPeople';
import PartsBar from './PartsBar';
import { FollowerControls, StarterPresence } from './FollowAlong';
import askToLeave from './askToLeave';

// The timed routine player (phase 4, reworked from the player hand-off, Dec 10): a full screen, like
// the routine builder, with the app's chrome hidden (AppShell treats the play route as a full page).
// It draws the run TimedPlayContext holds and sends taps back to it; the clock is wall-clock
// (utils/timedPlay.js), so nothing here counts.
//
// Top to bottom: End | the routine's name over "Round 2 of 3 · Step 3 of 5" | people, minimize; the
// named-parts progress bar (a button: it opens the whole routine, to read, never to jump); what is on
// now (picture, name, note); the clock and its tick line (or, on a step that waits for Done, the count-up
// counter with each person's check-in dot); one lane per person with their own target; where anyone on
// their own phone is; the Next bar; the transport controls.
//
// Leaving it -- the minimize button, Back, a tab -- never stops anything: the run plays on, the mini
// player (SessionBar) carries it, and tapping it comes back here. There is one way to stop, End, and
// it asks once. A run that reaches its end shows the finish first, then the review.
//
// One code path in every connectivity mode: nothing here touches the network (the how-to video is the
// video sheet's own, with its own offline line on resilience.md's register).

const HOLD_TO_UNLOCK_MS = 800;
const TICKS = 30; // the tick line under the time (hand-off, "Clock", Dec 11)
const SWEEP_MS = 650; // the ticks refill left to right as a new step starts
const FLY_MS = 500;
// The step's big picture takes the room the stage has left (Duet loop 4): about 200px for one person
// on a 390x844 phone, 120px for a family of three. Below HERO_MIN there is no room for it, and the
// picture goes back beside the name at 44px. Never wider than HERO_WIDTH of the column, never over
// HERO_MAX (an iPad).
const HERO_MIN = 100;
const HERO_MAX = 340;
const HERO_WIDTH = 0.6;
const HERO_GAP = 8;

// How far a page has grown past the one screen it is laid out for (.player's min-height), in px.
function overflowOf(page) {
  const oneScreen = parseFloat(getComputedStyle(page).minHeight);
  return Number.isFinite(oneScreen) ? Math.max(0, page.offsetHeight - oneScreen) : 0;
}

export default function TimedPlayer() {
  const play = useTimedPlay();
  // The player opens at its own top, where End and Minimize are. It kept the scroll of the page it
  // was opened from, so on a phone held sideways (844x389) it opened with End scrolled out of view
  // (Duet, 2026-12-18).
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  if (!play.ready) return null;
  // Nothing on this device to play (a link, a run already saved): the Log page.
  if (!play.run) return <Navigate to={LOG_PATH} replace />;
  if (play.run.status === 'review') {
    // Ran to its end (not End): the finish, once, before the review.
    return play.run.finished && !play.run.celebrated ? <Finish /> : <TimedReview />;
  }
  return <Playing />;
}

function useCatalogRow() {
  const { exercises } = useExercises();
  const byId = useMemo(() => new Map(exercises.map((e) => [String(e.id), e])), [exercises]);
  return (step) => (step ? (byId.get(String(step.exerciseId)) ?? { id: step.exerciseId }) : null);
}

function Playing() {
  const play = useTimedPlay();
  const { run } = play;
  const now = usePlayClock();
  const view = viewOf(run, now);
  const goBack = useGoBack();
  const personOf = usePlayPeople();
  const rowOf = useCatalogRow();
  const { openConfirm } = useUI();
  const [locked, setLocked] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [videoFor, setVideoFor] = useState(null);
  const putAwayRun = usePutAwayRun(queryClient);

  const onStep = view.kind === SEGMENT.STEP;
  const together = view.people.length > 1;
  // The exercise this moment is about: the one under way, or (getting ready, resting) the one coming.
  const focusStep = onStep ? view.step : view.nextStep;
  const focusRow = rowOf(focusStep);
  const focusVideo = exerciseVideo(focusRow);
  const next = nextAction(view);
  const nextRow = rowOf(view.nextStep);
  const countUp = onStep && view.waits;
  // Following someone else's run on this phone (phase 6): its one control is Leave, so End, the
  // lock, the controls, the Next bar and the check-ins all step aside for FollowerControls.
  const following = play.following;

  // --- Motion between segments: the next bar's picture flies into place, the ticks refill to
  // full, the lanes slide in one by one (the other way going back). None under reduced motion.
  const nowThumbRef = useRef(null);
  const heroRef = useRef(null);
  // What the big picture already takes of the room (its size and the gap it adds), so the room
  // measured is the same with and without it; see useHeroRoom.
  const heroTakenRef = useRef(0);
  const heroRoom = useHeroRoom(heroRef, heroTakenRef);
  // Getting ready shows it too, for the step about to start (Nate, 2026-12-26); a rest is about resting.
  const hero = (onStep || view.kind === SEGMENT.READY) && heroRoom >= HERO_MIN;
  useLayoutEffect(() => {
    heroTakenRef.current = hero ? heroRoom + HERO_GAP : 0;
  }, [hero, heroRoom]);
  const nextThumbRef = useRef(null);
  const lanesRef = useRef(null);
  const nextBarRef = useRef(null);
  const lastSeg = useRef(view.segIndex);
  // The get-ready's big picture is already the first step's: nothing flies when that step starts.
  const heroStays = useRef(false);
  const lastNextRect = useRef(null);
  const [sweeping, setSweeping] = useState(false);
  useLayoutEffect(() => {
    const from = lastSeg.current;
    lastSeg.current = view.segIndex;
    if (from !== view.segIndex) {
      const forward = view.segIndex > from;
      const rect = lastNextRect.current;
      const thumb = nowThumbRef.current;
      if (forward && rect && thumb && !heroStays.current) {
        const to = thumb.getBoundingClientRect();
        if (to.width > 0) {
          const dx = rect.left + rect.width / 2 - (to.left + to.width / 2);
          const dy = rect.top + rect.height / 2 - (to.top + to.height / 2);
          animate(thumb, [{ transform: `translate(${dx}px, ${dy}px) scale(${rect.width / to.width})` }, { transform: 'none' }], {
            duration: FLY_MS,
            easing: 'cubic-bezier(.2,.8,.2,1)',
          });
        }
      }
      const lanes = Array.from(lanesRef.current?.children ?? []);
      const step = lanes.length > 3 ? 55 : 110;
      lanes.forEach((lane, i) =>
        animate(lane, [{ opacity: 0, transform: `translateX(${forward ? 24 : -24}px)` }, { opacity: 1, transform: 'none' }], {
          duration: 320,
          delay: i * step,
          easing: 'ease-out',
          fill: 'backwards',
        }),
      );
      animate(nextBarRef.current, [{ opacity: 0, transform: `translateY(${forward ? 16 : -16}px)` }, { opacity: 1, transform: 'none' }], {
        duration: 320,
        delay: 120,
        easing: 'ease-out',
        fill: 'backwards',
      });
      setSweeping(true);
    }
    heroStays.current = hero && view.kind === SEGMENT.READY;
    lastNextRect.current = nextThumbRef.current?.getBoundingClientRect() ?? null;
  });
  useEffect(() => {
    if (!sweeping) return undefined;
    const t = setTimeout(() => setSweeping(false), SWEEP_MS + 50);
    return () => clearTimeout(t);
  }, [sweeping]);

  // The clock stops while End asks, so a step is judged by when End was TAPPED: one left 2 seconds in
  // is skipped however long the question sat open (Duet, Dec 13: a Plank ended 2s in came in as 0:05).
  // Cancel picks up where it was; a run already paused stays paused.
  //
  // Ended before anything was done, there is nothing to review: every line read Skipped over "No sets to
  // save" (Nate, 2.4 regression), so it just ends. Asked of the run as End would leave it.
  function askToEnd() {
    const wasPaused = view.paused;
    if (!wasPaused) play.pause();
    const empty = nothingDone(end(run, Date.now()));
    const says = empty
      ? "You haven't done any of it yet, so there's nothing to save."
      : 'Steps you did are kept for the review. Nothing is saved until you save it.';
    openConfirm(says, empty ? putAwayRun : play.end, {
      title: `End ${run.routineName ?? 'this routine'}?`,
      confirmLabel: 'End',
      destructive: true,
      onCancel: wasPaused ? undefined : play.resume,
    });
  }

  function showVideo() {
    setVideoFor({ name: focusStep.exerciseName, video: focusVideo, own: !focusRow?.isGlobal });
  }

  const progressLabel = `${metaText(view)}, ${leftShortText(view)}. Show the whole routine.`;

  return (
    <section
      className={`player${view.paused ? ' player--paused' : ''}${locked ? ' player--locked' : ''}${
        together ? ' player--crowd' : ''
      }`}
      aria-label="Routine player"
    >
      <header className="player-top">
        <div className="player-top-side">
          {following ? (
            <Button variant="secondary" size="sm" className="player-end" onClick={() => askToLeave(openConfirm, play)}>
              Leave
            </Button>
          ) : (
            !locked && (
              <Button variant="ghost" size="sm" className="player-end" onClick={askToEnd}>
                End
              </Button>
            )
          )}
        </div>
        <div className="player-heading">
          <span className="player-routine-name">{run.routineName ?? 'Routine'}</span>
          <span className="player-step-count">{phrasesKeptWhole(metaText(view))}</span>
        </div>
        <div className="player-top-side player-top-side--end">
          {!locked && together && (
            <IconButton icon={IconUsers} label="Who's working out" onClick={() => setShowPeople(true)} size={20} />
          )}
          <IconButton icon={IconMinimize} label="Minimize player" onClick={goBack} size={20} />
        </div>
      </header>

      <button type="button" className="player-progress pressable" onClick={() => setShowPlan(true)} aria-label={progressLabel}>
        <PartsBar view={view} />
        <span className="player-progress-line" aria-hidden="true">
          <span className="player-progress-so-far">{formatRestTime(Math.floor(view.workedMs / 1000))}</span>
          <span className="player-progress-pill">
            Routine <IconChevronDown size={14} />
          </span>
          <span className="player-progress-left">{leftShortText(view)}</span>
        </span>
      </button>

      <div
        className={`player-stage player-stage--${view.kind}${hero ? ' player-stage--hero' : ''}`}
        style={hero ? { '--player-hero-size': `${heroRoom}px` } : undefined}
      >
        {/* The room left over, split between this box and the spacer after the clock, so the picture
            (when it fits), the name and the clock sit in the middle of the stage (Duet loop 4 round 2:
            with the picture at the bottom of this box, 200px stood empty above it). useHeroRoom. */}
        <div className="player-hero" ref={heroRef} />
        {hero && (
          <span className="player-hero-thumb" ref={nowThumbRef}>
            <ExerciseThumb exercise={focusRow} large />
          </span>
        )}
        <div className="player-now">
          {onStep ? (
            <>
              {!hero && (
                <span className="player-now-thumb" ref={nowThumbRef}>
                  <ExerciseThumb exercise={focusRow} />
                </span>
              )}
              <div className="player-now-text">
                <h2 className="player-now-name">{nowTitle(view)}</h2>
                {view.step?.note && (
                  <span className="player-note-pill" title={view.step.note}>
                    {view.step.note}
                  </span>
                )}
              </div>
              {focusVideo && !locked && <IconButton icon={IconPlay} label="Show how-to video" onClick={showVideo} />}
            </>
          ) : (
            <>
              <h2 className="player-now-name player-now-name--phase">{nowTitle(view)}</h2>
              {/* What comes next is the bar below; its how-to is here, since the bar is a button. */}
              {focusVideo && !locked && (
                <Button variant="ghost" size="sm" onClick={showVideo} aria-label="Show how-to video" className="player-now-video">
                  <IconPlay size={14} />
                  <span className="player-now-video-text">
                    <span className="player-now-video-kicker">Up next</span>
                    <span className="player-now-video-name">How to do {focusStep.exerciseName}</span>
                  </span>
                </Button>
              )}
            </>
          )}
        </div>

        <Clock view={view} countUp={countUp} together={together} personOf={personOf} sweeping={sweeping} following={following} />
        <div className="player-stage-spacer" aria-hidden="true" />

        <Lanes view={view} focusStep={focusStep} personOf={personOf} lanesRef={lanesRef} locked={locked || following} />
      </div>

      {!following && <StarterPresence play={play} now={now} personOf={personOf} />}

      {/* The dock: the Next bar and the controls under it. It stays on screen at the bottom whenever
          the page is taller than the screen and scrolls (index.css); where everything fits, that does
          nothing. Always rendered, so the controls keep their tree position (HoldToUnlock holds state). */}
      <div className="player-dock">
        {/* What comes next, and the way there. The one button that says where a tap goes. Locked, it
            only shows what is next. */}
        <div ref={nextBarRef}>
          <NextBar
            label={following ? 'Up next' : next.label}
            name={nextLine(view)}
            row={nextRow}
            thumbRef={nextThumbRef}
            primary={next.primary}
            resting={!onStep}
            disabled={locked || following}
            onClick={next.act === 'done' ? play.done : play.skip}
          />
        </div>

        {following ? (
          <FollowerControls play={play} view={view} now={now} />
        ) : locked ? (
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
      </div>

      {showPlan && <PlanSheet view={view} run={run} personOf={personOf} rowOf={rowOf} onClose={() => setShowPlan(false)} />}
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

// How big the step's picture can be: the height of the stage's spare room, capped by the column's width
// and HERO_MAX. The spare room is split between the hero box and the spacer after the clock (each grows
// into it and contributes nothing to the stage's own height, so measuring cannot feed back), so it is
// twice the box, plus what the picture itself already takes (`takenRef`) when it is showing. 0 where
// nothing can measure (jsdom).
//
// A step with more under its picture (a note, targets) than the one before squeezes the box to nothing
// and then grows the PAGE, which the box can't see: it kept the last step's picture and pushed the
// controls off a small phone (Duet loop 6). So the page is watched too, and the picture gives back
// whatever the page has grown past one screen.
function useHeroRoom(ref, takenRef) {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const page = el.closest('.player');
    const measure = () => {
      const height = el.clientHeight * 2 + takenRef.current - HERO_GAP - overflowOf(page);
      setRoom(Math.max(0, Math.floor(Math.min(height, el.clientWidth * HERO_WIDTH, HERO_MAX))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(page);
    return () => observer.disconnect();
  }, [ref, takenRef]);
  return room;
}

// The clock: the big time, its caption, then a row of 30 ticks that go out from the right as the
// time drains (ticks on = time left / length x 30, rounded up). A new step refills them left to
// right. A step that waits (Until done, an Until ready rest) counts up instead, with each person's
// check-in dot in the ticks' place, so nothing jumps between steps. No ring (Nate, Dec 11).
function Clock({ view, countUp, together, personOf, sweeping, following }) {
  const counting = countUp || (view.waits && view.kind === SEGMENT.REST);
  const lit = counting ? 0 : Math.ceil((1 - (view.progress ?? 0)) * TICKS - 1e-9);
  return (
    <div className="player-counter">
      {/* The number changes every second: deliberately not a live region (it would talk over the
          whole step). The step change is what a screen reader hears, through the heading. */}
      <span className="player-clock-time" role="timer" aria-label={`${nowTitle(view)}, ${barDetail(view)}`}>
        {clockText(view)}
      </span>
      <span className="player-clock-caption">{view.paused ? 'Paused' : clockCaption(view, { following })}</span>
      <span className="player-tick-slot" aria-hidden="true">
        {counting ? (
          countUp &&
          together && (
            <span className="player-checkin-dots">
              {view.people.map((id) => {
                const checked = view.checks.map(String).includes(String(id));
                return (
                  <span
                    key={id}
                    className={`player-checkin-dot${checked ? ' player-checkin-dot--on' : ''}`}
                    style={{ '--person-color': personOf(id).color }}
                  />
                );
              })}
            </span>
          )
        ) : (
          <span className={`player-ticks${sweeping ? ' player-ticks--refill' : ''}`}>
            {Array.from({ length: TICKS }, (_, i) => (
              <span
                key={i}
                className={`player-tick${i % 5 === 0 ? ' player-tick--major' : ''}${i < lit ? ' player-tick--on' : ''}`}
                style={{ '--i': i }}
              />
            ))}
          </span>
        )}
      </span>
    </div>
  );
}

// One lane per person, each with their own target for the step on screen (or, getting ready and
// resting, the one coming). No target: a dash; nobody with a target on a timed step: its length.
// On a family step that waits for Done each lane has its check; the header counts them.
function Lanes({ view, focusStep, personOf, lanesRef, locked }) {
  const play = useTimedPlay();
  const together = view.people.length > 1;
  const onStep = view.kind === SEGMENT.STEP;
  const checking = onStep && view.waits && together;
  const checked = new Set(view.checks.map(String));
  const anyTarget = view.people.some((id) => targetText(focusStep?.targets?.[id]));
  const length = !anyTarget && focusStep?.durationSeconds > 0 ? stepLengthText(focusStep) : '';
  const nextName = view.nextStep?.exerciseName ?? 'Finish';
  // On your own the lane is only ever your target, so with no target there is nothing to show: the
  // clock, its caption and the Next bar say it all, and a lone "Target –" (or the step's length the
  // caption already gives) read as noise (Nate, Dec 10-11). A family keeps its lanes, since the
  // names and checks live there.
  if (!together && !anyTarget) return null;

  let header = null;
  if (view.kind === SEGMENT.READY) header = together ? 'Who’s in' : `Up first: ${nextName}`;
  else if (view.kind === SEGMENT.REST) header = `Up next: ${nextName}`;
  else if (checking) header = `${view.checks.length} of ${view.people.length} done`;
  else if (!view.waits) header = 'Keep going until the timer ends';

  return (
    <div className="player-lanes">
      {(header || checking) && (
        <div className="player-lanes-head">
          {header && <span>{header}</span>}
          {checking && !locked && !allChecked(view) && (
            <Button variant="ghost" size="sm" onClick={play.checkAll}>
              All done
            </Button>
          )}
        </div>
      )}
      <ul className="player-lane-list" ref={lanesRef} aria-label="Targets">
        {view.people.map((id) => {
          const person = personOf(id);
          const value = targetText(focusStep?.targets?.[id], { tight: together }) ?? (length || '–');
          const isChecked = checked.has(String(id));
          return (
            // On a step that waits, the whole tile checks the person (Duet loop 4 round 2: at 320 only the
            // circle did, a small target mid-workout). A pointer shortcut only: the circle stays the
            // one control per person for a screen reader and the keyboard, so a click on it is left to it.
            <li
              key={id}
              className={`player-lane${isChecked ? ' player-lane--done' : ''}${checking && !locked ? ' player-lane--tap' : ''}`}
              style={{ '--lane-color': person.color }}
              onClick={
                checking && !locked
                  ? (e) => {
                      if (!e.target.closest('.player-lane-check')) play.toggleCheck(id);
                    }
                  : undefined
              }
            >
              {/* Solo, the lane is just "Target": no picture of someone, since there's no one to tell apart. */}
              {together && (
                <PersonCircle personId={id} size={32} className="player-lane-avatar" />
              )}
              <span className="player-lane-text">
                <span className="player-lane-who">{together ? person.name : 'Target'}</span>
                <span className="player-lane-value">{value}</span>
              </span>
              {checking && (
                <button
                  type="button"
                  className={`player-lane-check pressable${isChecked ? ' player-lane-check--on' : ''}`}
                  aria-label={`${person.name} done`}
                  aria-pressed={isChecked}
                  disabled={locked}
                  onClick={() => play.toggleCheck(id)}
                >
                  <IconCheck size={20} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// The Next bar's words and what its tap does. Getting ready or resting, it starts the next step now
// (a round rest that waits: "Ready? Start", solid); on a timed step it skips there; on a step that
// waits it is the Done (the time counts): "Done, continue to" alone, "Continue to" for a family until
// everyone has checked in ("Everyone's done, continue to", solid).
function nextAction(view) {
  if (view.kind === SEGMENT.READY) return { label: 'Start now', act: 'skip' };
  if (view.kind === SEGMENT.REST) {
    return view.waits ? { label: 'Ready? Start', act: 'skip', primary: true } : { label: 'Skip rest', act: 'skip' };
  }
  if (view.waits) {
    if (view.people.length < 2) return { label: view.nextStep ? 'Done, continue to' : 'Done', act: 'done', primary: true };
    return allChecked(view)
      ? { label: 'Everyone’s done, continue to', act: 'done', primary: true }
      : { label: 'Continue to', act: 'done' };
  }
  return { label: 'Skip to', act: 'skip' };
}

function NextBar({ label, name, row, thumbRef, primary, disabled, onClick }) {
  const body = (
    <>
      <span className="player-next-thumb" ref={thumbRef}>
        {row ? (
          <ExerciseThumb exercise={row} />
        ) : (
          <span className="player-next-finish" aria-hidden="true">
            <IconCheck size={24} />
          </span>
        )}
      </span>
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

// One person's target in the list: every round's where they planned them apart, the one shown in bold.
function planTarget(run, step, personId, exercise) {
  const rounds = run.steps
    .filter((s) => step.round != null && s.round != null && s.baseIndex === step.baseIndex)
    .map(({ targets }) => {
      const t = targets?.[personId];
      return { targetWeight: t?.weight, targetReps: t?.reps, targetUnit: t?.unit };
    });
  if (rounds.length < 2 || rounds.every((t) => sameTarget(t, rounds[0]))) return targetText(step.targets?.[personId]);
  const { before, parts, after } = targetSetParts(rounds, exercise);
  return (
    <>
      {before}
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && ', '}
          {i + 1 === step.round ? <strong>{part}</strong> : part}
        </Fragment>
      ))}
      {/* The unit stays with the last number when the line wraps. */}
      {after.replace(' ', '\u00a0')}
    </>
  );
}

// The whole routine, to read (taps on it do nothing: the transport moves the run), in the builder's and
// the review's own containers (RoutineParts; Nate, 2026-12-26). The workout is there once, whatever its
// rounds: its box says "Repeats 3 times" and which round is under way. The picture's corner counts the
// rounds really done ("×3", "1/3", the check: Nate, 2026-12-26), and the round under way
// has no second mark: the step on screen is highlighted with its live time, the ones behind it are muted, and a
// skipped one says so. Rests are slim lines; each person's target is a tag.
function PlanSheet({ view, run, personOf, rowOf, onClose }) {
  const together = view.people.length > 1;
  // The round whose steps stand for the workout: the one under way, the last once past it, else the first.
  const shownRound = view.section === MAIN ? (view.round ?? 1) : view.section === COOLDOWN ? (run.rounds ?? 1) : 1;
  const focus = view.kind === SEGMENT.STEP ? view.stepIndex : view.nextStepIndex;
  const groups = [WARMUP, MAIN, COOLDOWN]
    .map((section) => ({
      section,
      rows: run.steps
        .map((step, index) => ({ step, index }))
        .filter(({ step }) => sectionOf(step) === section && (section !== MAIN || (step.round ?? 1) === shownRound)),
    }))
    .filter((g) => g.rows.length > 0);
  const rounds = run.rounds ?? 1;
  const structured = hasSections({ rounds }, run.steps);

  return (
    <Modal title={run.routineName ?? 'Routine'} onClose={onClose} align="bottom" width={480}>
      {groups.map((group) => {
        const repeats = group.section === MAIN && rounds > 1;
        return (
          <RoutineSection
            key={group.section}
            heading={structured ? SECTION_NAMES[group.section] : 'Exercises'}
            repeats={repeats}
            rounds={rounds}
            count={group.rows.length}
            status={view.section === MAIN ? `Round ${shownRound} of ${rounds}` : undefined}
            footer={
              repeats &&
              run.roundRest && (
                <RoundRestLine value={run.roundRest.untilReady ? 'Until ready' : formatRestTime(run.roundRest.seconds)} />
              )
            }
          >
            {group.rows.map(({ step, index }, i) => {
              const current = index === focus && view.kind === SEGMENT.STEP;
              const past = index < focus;
              const nextInGroup = group.rows[i + 1]?.step;
              const rest = nextInGroup ? restAfter(step, i, group.rows.length, nextInGroup) : 0;
              const { done: count, of } = roundsDone(run, step.baseIndex ?? index);
              const done = count === of;
              const length = current
                ? clockText(view)
                : past && wasSkipped(run, index)
                  ? 'Skipped'
                  : step.durationSeconds > 0
                  ? formatRestTime(step.durationSeconds)
                  : 'Until done';
              return (
                <li key={index} className="routine-step plan-item">
                  <div className={`plan-row${current ? ' plan-row--current' : ''}${past ? ' plan-row--past' : ''}`} aria-current={current ? 'step' : undefined}>
                    <span className="plan-thumb">
                      <ExerciseThumb exercise={rowOf(step)} />
                      <ProgressBadge count={count} of={of > 1 ? of : null} done={done} />
                    </span>
                    <span className="plan-text">
                      <span className="plan-name">{step.exerciseName}</span>
                      {(done || of > 1) && (
                        <span className="sr-only">{done ? 'Done' : `${count} of ${of} rounds done`}</span>
                      )}
                      {step.note && <span className="plan-note">{step.note}</span>}
                      <span className="plan-tags">
                        {view.people.map((id) => {
                          const t = planTarget(run, step, id, rowOf(step));
                          if (!t) return null;
                          return (
                            <span key={id} className="plan-tag" style={{ '--person-color': personOf(id).color }}>
                              {together && `${personOf(id).name} `}
                              {t}
                            </span>
                          );
                        })}
                      </span>
                    </span>
                    <span className="plan-time">{length}</span>
                  </div>
                  {rest > 0 && <p className="plan-rest">Rest {formatRestTime(rest)}</p>}
                </li>
              );
            })}
          </RoutineSection>
        );
      })}
    </Modal>
  );
}

// The finish (~2s of motion, then it waits): the ring closes green, a check draws, dots burst in the
// people's colours; who did it, the time, the exercises, the rounds; then the review.
function Finish() {
  const play = useTimedPlay();
  const { run } = play;
  const { people: household } = useAuth();
  const personOf = usePlayPeople();
  // Who did it HERE: someone following on their own phone has their own finish there (phase 6).
  const people = (run.people ?? []).filter((p) => p.to == null && !p.away).map((p) => p.personId);
  const together = people.length > 1;
  const soloName = household?.find((p) => String(p.id) === String(people[0]))?.name;
  const worked = Math.max(0, (run.endedAt ?? Date.now()) - run.startedAt - (run.pausedMs ?? 0));
  // Exercises DONE, by anyone, counted as the review's lines (an exercise once, whatever its rounds):
  // the same count the end sheet's "5 of 6 done" and the workout card's "5 exercises" give. It counted
  // every exercise in the routine, skipped ones too, so the finish said 6 where both said 5 (Duet, Dec 11).
  const exercises = useMemo(() => {
    const done = new Set();
    for (const personId of run.people.map((p) => p.personId)) {
      for (const line of reviewLines(reviewRows(run, personId))) {
        if (line.rounds.some((r) => r.ticked || r.saved)) done.add(line.key);
      }
    }
    return done.size;
  }, [run]);
  const rounds = run.rounds ?? 1;
  const name = run.routineName ?? 'Routine';
  // Every step skipped: nothing to praise, so no check and no ticks either (Duet loop 6).
  const nothingDone = exercises === 0;
  const title =
    nothingDone
      ? 'Nothing logged this time'
      : together
        ? 'Nice work, everyone'
        : `Nice work${soloName ? `, ${soloName}` : ''}`;
  const sub = nothingDone ? name : together ? `${name}, finished together` : `${name} complete`;
  const burst = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        angle: (i / 14) * 360,
        color: personOf(people[i % Math.max(1, people.length)]).color,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <section className="player player-finish" aria-label="Routine finished">
      {!nothingDone && (
        <div className="finish-mark" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <circle className="finish-halo" cx="60" cy="60" r="56" />
            <circle className="finish-ring" cx="60" cy="60" r="46" transform="rotate(-90 60 60)" />
            <path className="finish-check" d="M40 61 L54 75 L81 47" />
          </svg>
          {burst.map((b, i) => (
            <span key={i} className="finish-burst" style={{ '--angle': `${b.angle}deg`, background: b.color }} />
          ))}
        </div>
      )}
      <h2 className="finish-title">{title}</h2>
      <p className="finish-sub">{sub}</p>
      <dl className="finish-stats">
        <div>
          <dt>Time</dt>
          <dd>{formatRestTime(Math.floor(worked / 1000))}</dd>
        </div>
        <div>
          <dt>Exercises</dt>
          <dd>{exercises}</dd>
        </div>
        {rounds > 1 && (
          <div>
            <dt>Rounds</dt>
            <dd>{rounds}</dd>
          </div>
        )}
      </dl>
      <ul className="finish-people" aria-label="Who did it">
        {people.map((id) => {
          const person = personOf(id);
          return (
            <li key={id} aria-label={person.name}>
              <PersonCircle personId={id} size={32} className="player-lane-avatar" />
              {!nothingDone && (
                <span className="finish-badge" aria-hidden="true">
                  <IconCheck size={12} />
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Button variant="primary" onClick={play.celebrated} className="finish-review">
        Review and save
      </Button>
    </section>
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
  const inRun = new Set(play.run.people.filter((p) => p.to == null && !p.away).map((p) => String(p.personId)));
  // Following on their own phone (phase 6): not this phone's to drop out or bring back.
  const away = new Set(play.run.people.filter((p) => p.to == null && p.away).map((p) => String(p.personId)));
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
          // Busy with ANOTHER routine: someone dropped out of this run still holds it in their slice,
          // which disabled their own way back in (Duet, Dec 17).
          const inThisRun = play.run.people.some((p) => String(p.personId) === String(person.id));
          const busy = !isIn && !inThisRun && activeRoutinesByPerson?.[person.id];
          return (
            <li key={person.id}>
              <span>{person.name}</span>
              {away.has(String(person.id)) ? (
                <span className="player-people-away">On their own phone</span>
              ) : isIn ? (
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

// "Round 1 of 2 · Step 1 of 3" has 96px between End and the people at 320px: it breaks at the middot,
// onto two centred lines, and never inside a phrase (it ran under the people button, Duet, Dec 13).
// The space BEFORE the middot is unbreakable too, so a wrap leaves the dot at the end of the first
// line and the second never starts with one ("Warm-up / · Step 1 of 1", Duet, Dec 14).
function phrasesKeptWhole(text) {
  return text
    .split(' · ')
    .map((part) => part.replace(/ /g, '\u00a0'))
    .join('\u00a0· ');
}
