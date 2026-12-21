import { useRef, useState } from 'react';
import { usePlayClock, useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { SEGMENT, viewOf } from '../../utils/timedPlay';
import { formatTime } from '../../utils/datetime';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';
import { IconCheck, IconPause, IconPlay } from '../shared/icons';
import { allChecked, clockText, nowTitle, placeText, stepLine, targetText } from './playText';
import { usePlayPeople } from './playPeople';
import PartsBar from './PartsBar';

// The mini player (phase 4, reworked from the player hand-off, Dec 10, and slimmed in Duet loop 4,
// Dec 21): what the session bar shows while a timed routine plays and the player is not on screen.
// One 52px row in the session bar's place and at its height, in the surface color with a top border:
// the parts as one unlabeled line along the top edge, the step's 36px picture (the next one, faded
// under "Next", while resting), its name and note, where the run is, the big time, and ONE button for
// what the moment needs (Pause/Play, Done, "1 of 3", Next, Start, Review).
//
// A tap anywhere else, or a swipe up, opens the player, like a music app's mini player (Nate, Dec 21:
// no handle and no pull-up tray; the player already shows everything the tray did). The one thing
// left above the bar is the checks: in a family run "1 of 3" opens a small sheet with each person's
// check, and nothing else.
//
// It REPLACES the session bar's contents rather than stacking a second bar (frontend-core.md: one
// fixed box), and the rest timer's readout with it: the player is the one clock while it plays. Same
// height as the session bar, so SessionBar reserves the one height for both.
//
// On a phone FOLLOWING someone else's run (phase 6) it has no button at all: every control there is
// the starter's, and a Pause that did nothing was the one Duet found (Dec 16). Leave is in the player.
//
// Waiting for its review, it says so: the name, "Finished 4:12 PM · not saved yet" (or "Ended" for a
// run stopped early; Duet, Dec 11), and Review. The state is on the second line because a long name
// is cut off, and it took "ended" with it (320px, Dec 13).

const SWIPE_PX = 24;
const CAPTURE_PX = 8; // moved this far, the bar keeps the pointer (onPointerMove)

export default function PlayingBar() {
  const play = useTimedPlay();
  const { run } = play;
  const now = usePlayClock();
  const { exercises } = useExercises();
  const personOf = usePlayPeople();
  const [checksOpen, setChecksOpen] = useState(false);
  const swipeFrom = useRef(null);
  const view = viewOf(run, now);
  const inReview = play.inReview;
  const following = play.following;

  const onPointerDown = (e) => {
    swipeFrom.current = e.clientY;
  };
  // Once a finger or the mouse has moved, the bar keeps the pointer, so letting go above it still
  // ends the swipe here (Duet loop 4 round 2: a mouse drag up released off the bar and did nothing).
  // Not at pointerdown: a captured pointer's click goes to the bar, and a tap on its button would
  // stop reaching the button.
  const onPointerMove = (e) => {
    const from = swipeFrom.current;
    if (from == null || Math.abs(e.clientY - from) < CAPTURE_PX) return;
    if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerCancel = () => {
    swipeFrom.current = null;
  };
  const onPointerUp = (e) => {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from == null) return;
    const dy = e.clientY - from;
    if (dy <= -SWIPE_PX) play.openPlayer();
    else if (dy >= SWIPE_PX) setChecksOpen(false);
  };

  const onStep = view.kind === SEGMENT.STEP;
  const together = view.people.length > 1;
  const shownStep = onStep ? view.step : view.nextStep;
  const row = shownStep ? (exercises.find((e) => String(e.id) === String(shownStep.exerciseId)) ?? { id: shownStep.exerciseId }) : null;
  const checking = onStep && view.waits && together && !following;
  const checked = new Set(view.checks.map(String));
  const showChecks = checksOpen && checking;
  const title = inReview ? (run.routineName ?? 'Routine') : onStep ? stepLine(view.step) : nowTitle(view);
  const place = placeText(view);
  const nextName = view.nextStep?.exerciseName;
  const detail = inReview
    ? `${run.finished ? 'Finished' : 'Ended'} ${formatTime(new Date(run.endedAt).toISOString())} · not saved yet`
    : [place, nextName ? `Next: ${nextName}` : 'Next: Finish'].filter(Boolean).join(' · ');
  const timeNote = view.paused ? 'Paused' : view.waits ? 'so far' : 'left';

  // The one button.
  let action;
  if (following) action = null; // every control is the starter's (above)
  else if (inReview) action = <Button variant="secondary" size="sm" onClick={play.openPlayer} className="playing-bar-action">Review</Button>;
  else if (view.paused) action = <IconAction label="Resume" icon={IconPlay} onClick={play.togglePause} />;
  else if (view.waits && view.kind === SEGMENT.REST) action = <Button variant="primary" size="sm" onClick={play.skip} className="playing-bar-action">Start</Button>;
  else if (onStep && view.waits && !together) action = <Button variant="primary" size="sm" onClick={play.done} className="playing-bar-action">Done</Button>;
  else if (checking && allChecked(view)) action = <Button variant="primary" size="sm" onClick={play.done} className="playing-bar-action">Next</Button>;
  else if (checking)
    action = (
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setChecksOpen((v) => !v)}
        className="playing-bar-action"
        aria-expanded={showChecks}
        aria-controls={showChecks ? 'playing-bar-checks' : undefined}
        aria-label={`${view.checks.length} of ${view.people.length} done. ${showChecks ? 'Hide' : 'Show'} checks`}
      >
        {view.checks.length} of {view.people.length}
      </Button>
    );
  else action = <IconAction label="Pause" icon={IconPause} onClick={play.togglePause} />;

  return (
    <div
      // `session-bar` is the box (fixed, safe-area, z-index) and every rule that hides it with the
      // chrome; `playing-bar` is what differs.
      className="session-bar playing-bar"
      role="region"
      aria-label="Routine playing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {showChecks && (
        <ul className="playing-bar-checks" id="playing-bar-checks" aria-label="Checks">
          {view.people.map((id) => {
            const person = personOf(id);
            const target = targetText(shownStep?.targets?.[id]) ?? '–';
            const isChecked = checked.has(String(id));
            return (
              <li key={id}>
                <span className="player-lane-avatar" style={{ background: person.color }} aria-hidden="true">
                  {person.initial}
                </span>
                <span className="playing-bar-checks-who">{person.name}</span>
                <span className="playing-bar-checks-target">{target}</span>
                <button
                  type="button"
                  className={`player-lane-check pressable${isChecked ? ' player-lane-check--on' : ''}`}
                  aria-label={`${person.name} done`}
                  aria-pressed={isChecked}
                  onClick={() => play.toggleCheck(id)}
                >
                  <IconCheck size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!inReview && view.parts.length > 0 && (
        <div className="playing-bar-parts">
          <PartsBar view={view} small labels={false} />
        </div>
      )}
      <div className="playing-bar-row">
        <span className={`playing-bar-thumb${!onStep && !inReview ? ' playing-bar-thumb--next' : ''}`} aria-hidden="true">
          {row && !inReview ? (
            <ExerciseThumb exercise={row} />
          ) : (
            <span className="player-next-finish">
              <IconCheck size={20} />
            </span>
          )}
          {!onStep && !inReview && row && <span className="playing-bar-next-tag">Next</span>}
        </span>
        <button
          type="button"
          className="playing-bar-main"
          onClick={play.openPlayer}
          aria-label={`${title}, ${detail}${inReview ? '' : `, ${clockText(view)} ${timeNote}`}. Open player`}
        >
          <span className="playing-bar-title">{title}</span>
          <span className="playing-bar-detail">{detail}</span>
        </button>
        {!inReview && (
          <span className="playing-bar-time" aria-hidden="true">
            <span className="playing-bar-time-value">{clockText(view)}</span>
            <span className="playing-bar-time-note">{timeNote}</span>
          </span>
        )}
        {action}
      </div>
    </div>
  );
}

function IconAction({ label, icon: Icon, onClick }) {
  return (
    <button type="button" className="playing-bar-icon pressable" aria-label={label} onClick={onClick}>
      <Icon size={22} />
    </button>
  );
}
