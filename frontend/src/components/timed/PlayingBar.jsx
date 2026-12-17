import { useRef, useState } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayClock, useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { SEGMENT, viewOf } from '../../utils/timedPlay';
import { formatTime } from '../../utils/datetime';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';
import { IconCheck, IconPause, IconPlay } from '../shared/icons';
import { allChecked, clockText, metaText, nowTitle, placeText, routineLeftText, stepLine, targetText } from './playText';
import { usePlayPeople } from './playPeople';
import PartsBar from './PartsBar';
import askToLeave from './askToLeave';

// The mini player (phase 4, reworked from the player hand-off, Dec 10): what the session bar shows
// while a timed routine plays and the player is not on screen. One row in the session bar's place, in
// the surface colour with a top border: the named-parts bar across the top, the step's picture (the
// next one, faded under "Next", while resting), its name and note, where the run is, the big time,
// and ONE button for what the moment needs (Pause/Play, Done, "1 of 3", Next, Start, Review). A tap
// anywhere else opens the player; the handle (or a swipe up) opens a tray above it with the rest.
//
// It REPLACES the session bar's contents rather than stacking a second bar (frontend-core.md: one
// fixed box), and the rest timer's readout with it: the player is the one clock while it plays. It is
// taller than the session bar, and SessionBar reserves its height (`playingBarHeight`).
//
// On a phone FOLLOWING someone else's run (phase 6) it has no button at all: every control there is
// the starter's, and a Pause that did nothing was the one Duet found (Dec 16). Its tray has no
// check-ins, and Leave where End routine would be.
//
// Waiting for its review, it says so: the name, "Finished 4:12 PM · not saved yet" (or "Ended" for a
// run stopped early; Duet, Dec 11), and Review. The state is on the second line because a long name
// is cut off, and it took "ended" with it (320px, Dec 13).

const SWIPE_PX = 24;

export default function PlayingBar() {
  const play = useTimedPlay();
  const { run } = play;
  const now = usePlayClock();
  const { openConfirm } = useUI();
  const { exercises } = useExercises();
  const personOf = usePlayPeople();
  const [open, setOpen] = useState(false);
  const swipeFrom = useRef(null);
  const view = viewOf(run, now);
  const inReview = play.inReview;
  const following = play.following;

  const onPointerDown = (e) => {
    swipeFrom.current = e.clientY;
  };
  const onPointerUp = (e) => {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from == null) return;
    const dy = e.clientY - from;
    if (dy <= -SWIPE_PX) setOpen(true);
    else if (dy >= SWIPE_PX) setOpen(false);
  };

  function askToEnd() {
    openConfirm('Steps you did are kept for the review. Nothing is saved until you save it.', play.end, {
      title: `End ${run.routineName ?? 'this routine'}?`,
      confirmLabel: 'End',
      destructive: true,
    });
  }

  const onStep = view.kind === SEGMENT.STEP;
  const together = view.people.length > 1;
  const shownStep = onStep ? view.step : view.nextStep;
  const row = shownStep ? (exercises.find((e) => String(e.id) === String(shownStep.exerciseId)) ?? { id: shownStep.exerciseId }) : null;
  const title = inReview ? (run.routineName ?? 'Routine') : onStep ? stepLine(view.step) : nowTitle(view);
  const place = placeText(view);
  const nextName = view.nextStep?.exerciseName;
  const detail = inReview
    ? `${run.finished ? 'Finished' : 'Ended'} ${formatTime(new Date(run.endedAt).toISOString())} · not saved yet`
    : [place, nextName ? `Next: ${nextName}` : 'Next: Finish'].filter(Boolean).join(' · ');
  const timeNote = view.paused ? 'Paused' : view.waits ? 'so far' : 'left';
  const checking = onStep && view.waits && together && !following;
  const checked = new Set(view.checks.map(String));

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
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)} className="playing-bar-action" aria-label={`${view.checks.length} of ${view.people.length} done. Show checks`}>
        {view.checks.length} of {view.people.length}
      </Button>
    );
  else action = <IconAction label="Pause" icon={IconPause} onClick={play.togglePause} />;

  return (
    <div
      // `session-bar` is the box (fixed, safe-area, z-index) and every rule that hides it with the
      // chrome; `playing-bar` is what differs.
      className={`session-bar playing-bar${open ? ' playing-bar--open' : ''}${view.parts.length > 1 ? '' : ' playing-bar--single'}`}
      role="region"
      aria-label="Routine playing"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      {open && !inReview && (
        <div className="playing-bar-tray" id="playing-bar-tray">
          <p className="playing-bar-tray-line">
            <strong>{metaText(view)}</strong> · {routineLeftText(view)}
          </p>
          {view.nextStep && <p className="playing-bar-tray-line">Up next: {stepLine(view.nextStep)}</p>}
          {shownStep && (
            <ul className="playing-bar-tray-people">
              {view.people.map((id) => {
                const person = personOf(id);
                const target = targetText(shownStep.targets?.[id]) ?? '–';
                const isChecked = checked.has(String(id));
                return (
                  <li key={id}>
                    <span className="player-lane-avatar" style={{ background: person.color }} aria-hidden="true">
                      {person.initial}
                    </span>
                    <span className="playing-bar-tray-who">{together ? person.name : 'Target'}</span>
                    <span className="playing-bar-tray-target">{target}</span>
                    {checking && (
                      <button
                        type="button"
                        className={`player-lane-check pressable${isChecked ? ' player-lane-check--on' : ''}`}
                        aria-label={`${person.name} done`}
                        aria-pressed={isChecked}
                        onClick={() => play.toggleCheck(id)}
                      >
                        <IconCheck size={18} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="playing-bar-tray-actions">
            {following ? (
              <Button variant="secondary" size="sm" onClick={() => askToLeave(openConfirm, play)}>
                Leave
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={askToEnd}>
                End routine
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={play.openPlayer}>
              Open player
            </Button>
          </div>
        </div>
      )}
      {!inReview && (
        <button
          type="button"
          className="playing-bar-handle"
          aria-label={open ? 'Show less' : 'Show more'}
          aria-expanded={open}
          aria-controls={open ? 'playing-bar-tray' : undefined}
          onClick={() => setOpen((v) => !v)}
        >
          <span aria-hidden="true" />
        </button>
      )}
      {!inReview && view.parts.length > 0 && (
        <div className="playing-bar-parts">
          <PartsBar view={view} small />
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
