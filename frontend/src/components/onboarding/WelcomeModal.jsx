import { useRef } from 'react';
import { createPortal } from 'react-dom';
import logo from '../../assets/huddle-lockup-horizontal-ondark.svg';
import Button from '../shared/Button';
import { useArrival } from '../../hooks/useArrival';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { settle } from '../../lib/motion';
import { dayOneIn, dayOneIntoLog } from './dayOneMotion';

// The very first thing a brand-new account sees, on its first login only (armed at email
// confirmation -- see AuthContext.confirmEmail and lib/onboardingPending.js). An existing account
// never sees this again; it replays the identical tour from a button on the Help tab instead,
// which is exactly why the last line says so -- "Not now" has to read as a postponement, not a
// one-way door.
//
// "Day 1", picked by Nate from ten sketches (2026-12-30), with the logo on it. Not a Modal, which is a
// surface-colored panel with a header and an X: this is one of the app's two dark keepsake moments. It
// keeps everything a Modal promises: the page behind is locked, Tab stays in, Escape is "Not now", and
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
  const later = leave(onDismiss);
  const dialogRef = useRef(null);
  useDialogFocus(dialogRef, later);

  return createPortal(
    <div ref={scrimRef} className="day-one-scrim" data-scroll-lock="" onPointerDown={settle}>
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
        </div>
        <div className="day-one-rest">
          <h2 className={`day-one-hello${called?.length > 14 ? ' day-one-hello--long' : ''}`}>{called ? `Welcome, ${called}` : 'Welcome'}</h2>
          <p className="day-one-line">Every set from here on counts.</p>
          <div className="day-one-buttons">
            <Button onClick={leave(onAccept)} variant="primary" size="lg" fullWidth>
              Show me around
            </Button>
            <Button onClick={later} variant="ghost" size="lg" fullWidth>
              Not now
            </Button>
            <p className="day-one-note">About a minute. You can start it later in Help.</p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
