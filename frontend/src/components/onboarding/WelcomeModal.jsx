import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import logo from '../../assets/huddle-lockup-horizontal-ondark.svg';
import { keepPillLit } from '../auth/pillIntoApp';
import ExerciseThumb from '../shared/ExerciseThumb';
import { useArrival } from '../../hooks/useArrival';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { settle } from '../../lib/motion';
import { dayOneIn, dayOneIntoLog } from './dayOneMotion';

const DRAWINGS = ['push-up', 'barbell-back-squat', 'dumbbell-row'];

// The very first thing a brand-new account sees, on its first login only (armed at email
// confirmation -- see AuthContext.confirmEmail and lib/onboardingPending.js). An existing account
// never sees this again; it replays the identical tour from a button on the Help tab instead,
// which is exactly why the last line says so: "Let's go" has to read as a postponement of the tour,
// not a one-way door.
//
// "Let's go" comes first and leads where "Not now" did: the Log page, whose first row is the ready-made
// workouts (Nate, 2026-12-30: "so it does exactly what 'not now' does today"). The tour is second.
//
// "Day 1", picked by Nate from ten sketches (2026-12-30), with the logo on it. Not a Modal, which is a
// surface-colored panel with a header and an X: this is one of the app's two dark keepsake moments. It
// keeps everything a Modal promises: the page behind is locked, Tab stays in, Escape is "Let's go", and
// a tap beside the card never closes it. Such a tap only finishes the movement (`settle`). Both
// buttons are there from the first frame.
export default function WelcomeModal({ name, onAccept, onDismiss }) {
  // A long full name is its first name here, and a long first name gets smaller letters, then more lines.
  const called = name?.length > 14 ? name.split(/\s+/)[0] : name;
  const scrimRef = useArrival(dayOneIn);
  const leave = (then) => () => {
    dayOneIntoLog(scrimRef.current);
    then();
  };
  const go = leave(onDismiss);
  const dialogRef = useRef(null);
  const pillRef = useRef(null);
  useLayoutEffect(() => keepPillLit(pillRef.current, dialogRef.current), []);
  useDialogFocus(dialogRef, go);

  // Not under a finger on a button: finishing the movement would take the button out from under it.
  const finishMoving = (e) => { if (!e.target.closest('button')) settle(); };

  return createPortal(
    <div ref={scrimRef} className="day-one-scrim" data-scroll-lock="" onPointerDown={finishMoving}>
      <span ref={pillRef} className="day-one-you" aria-hidden="true" />
      <div ref={dialogRef} className="day-one" role="dialog" aria-modal="true" aria-label="Welcome to Huddle" tabIndex={-1}>
        <span className="day-one-glow" aria-hidden="true">
          <span className="day-one-light" />
        </span>
        <div className="day-one-hero">
          <img className="day-one-logo" src={logo} alt="Huddle" />
          <p className="day-one-day">
            <span className="day-one-word">Day</span>{' '}
            <span className="day-one-one">
              <span className="day-one-shade" aria-hidden="true" />
              <span className="day-one-digit">1</span>
            </span>
          </p>
          {/* Huddle's own drawings, on the cream they are always on. They hop when the 1 lands. */}
          <div className="day-one-drawings" aria-hidden="true">
            {DRAWINGS.map((imageKey) => (
              <ExerciseThumb key={imageKey} exercise={{ imageKey }} />
            ))}
          </div>
        </div>
        <div className="day-one-rest">
          <h2 className={`day-one-hello${called?.length > 14 ? ' day-one-hello--long' : ''}`}>{called ? `Welcome, ${called}` : 'Welcome'}</h2>
          <p className="day-one-line">Every PR starts with a first set.</p>
          <div className="day-one-buttons">
            {/* Soft, never a solid orange block on the dark card (Nate, 2026-12-26). */}
            <button type="button" className="dark-card-button pressable" onClick={go}>
              Let’s go
            </button>
            <button type="button" className="dark-card-button dark-card-button--quiet pressable" onClick={leave(onAccept)}>
              Show me around
            </button>
            <p className="day-one-note">The tour takes about a minute. It’s in Help too.</p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
