import { useRef, useState } from 'react';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { usePlayClock, useTimedPlay } from '../../context/TimedPlayContext';
import { SEGMENT, viewOf } from '../../utils/timedPlay';
import { formatTime } from '../../utils/datetime';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { IconChevronDown, IconChevronUp, IconPause, IconPlay } from '../shared/icons';
import { barDetail, nowTitle, routineLeftText, stepCountText, targetText } from './playText';

// The playing bar (phase 4; Nate, Dec 7: "reuse the existing session workout banner"): what the
// session bar shows while a timed routine plays and the player is not on screen. The music app's "now
// playing" bar: the same fixed box and height as the session bar, in the accent colour so it reads as
// something running, with the step and its clock, a pause button, and a tap anywhere else to open the
// player. The chevron (or a swipe up) opens a tray above it with what is next, the routine's time
// left and the targets; a swipe down or the chevron closes it.
//
// It REPLACES the session bar's contents rather than stacking a second bar (frontend-core.md: one
// fixed box), and the rest timer's readout with it: the player is the one clock while it plays. End
// workout is the player's End, then the review.
//
// Waiting for its review, it says so ("Legs complete · Review") and opens the review.

const SWIPE_PX = 24;

export default function PlayingBar() {
  const play = useTimedPlay();
  const { run } = play;
  const now = usePlayClock();
  const { openConfirm } = useUI();
  const { people } = useAuth();
  const [open, setOpen] = useState(false);
  const swipeFrom = useRef(null);
  const view = viewOf(run, now);
  const inReview = play.inReview;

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

  const progress = inReview ? 1 : (view.progress ?? 0);
  const title = inReview ? `${run.routineName ?? 'Routine'} complete` : nowTitle(view);
  const detail = inReview
    ? `Ended ${formatTime(new Date(run.endedAt).toISOString())} · not saved yet`
    : `${barDetail(view)} · ${run.routineName ?? 'Routine'}`;
  const nameOf = (id) => people?.find((p) => String(p.id) === String(id))?.name ?? 'Someone';
  const shownStep = view.kind === SEGMENT.STEP ? view.step : view.nextStep;

  return (
    <div
      // `session-bar` is the box (fixed, safe-area, z-index) and every rule that hides it with the
      // chrome; `playing-bar` is what differs.
      className={`session-bar playing-bar${open ? ' playing-bar--open' : ''}`}
      role="region"
      aria-label="Routine playing"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      {open && !inReview && (
        <div className="playing-bar-tray" id="playing-bar-tray">
          <p className="playing-bar-tray-line">
            <strong>{stepCountText(view)}</strong> · {routineLeftText(view)}
          </p>
          {view.nextStep && view.kind === SEGMENT.STEP && (
            <p className="playing-bar-tray-line">Up next: {view.nextStep.exerciseName}</p>
          )}
          {shownStep &&
            view.people.map((personId) => {
              const target = targetText(shownStep.targets?.[personId]);
              if (!target) return null;
              return (
                <p key={personId} className="playing-bar-tray-line">
                  {view.people.length > 1 ? `${nameOf(personId)}: ` : 'Target: '}
                  {target}
                </p>
              );
            })}
          <div className="playing-bar-tray-actions">
            <Button variant="secondary" size="sm" onClick={askToEnd}>
              End routine
            </Button>
            <Button variant="primary" size="sm" onClick={play.openPlayer}>
              Open player
            </Button>
          </div>
        </div>
      )}
      <div className="playing-bar-progress" style={{ width: `${progress * 100}%` }} aria-hidden="true" />
      <div className="playing-bar-row">
        {!inReview && (
          <IconButton
            icon={open ? IconChevronDown : IconChevronUp}
            label={open ? 'Show less' : 'Show more'}
            aria-expanded={open}
            aria-controls={open ? 'playing-bar-tray' : undefined}
            onClick={() => setOpen((v) => !v)}
            className="playing-bar-icon"
          />
        )}
        <button type="button" className="playing-bar-main" onClick={play.openPlayer} aria-label={`${title}, ${detail}. Open player`}>
          <span className="playing-bar-title">{title}</span>
          <span className="playing-bar-detail">{detail}</span>
        </button>
        {inReview ? (
          <Button variant="secondary" size="sm" onClick={play.openPlayer} className="playing-bar-review">
            Review
          </Button>
        ) : (
          <IconButton
            icon={view.paused ? IconPlay : IconPause}
            label={view.paused ? 'Resume' : 'Pause'}
            onClick={play.togglePause}
            className="playing-bar-icon"
            size={22}
          />
        )}
      </div>
    </div>
  );
}
