import { useEffect, useRef, useState } from 'react';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { askForWorkoutAccess, endWorkoutSession, keepWorkoutSession } from '../../lib/native';
import Modal from '../shared/Modal';
import { workoutUntil } from './liveActivityContent';

// Lets the Lock Screen card follow a routine on a locked iPhone, by keeping a workout running while the
// routine plays (lib/native/workoutSession.js). Mounted once, in AppShell, so signing out ends it.
// Nothing on the web.
//
// The first routine that needs it asks for Apple Health: one short explanation, then Apple's own page.
// Apple decides what this may look like: a single button that leads to that page, no way round it, and
// nothing about which answer to give.
// Not a connectivity branch: a workout is local to the phone and needs no network.
export default function LockedRoutine() {
  const { run, following, pause, resume } = useTimedPlay();
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const pausedHere = useRef(false);

  const key = run?.key ?? null;
  const until = workoutUntil(run);
  const paused = run?.pausedAt != null;

  useEffect(() => {
    if (until == null) {
      endWorkoutSession();
      return undefined;
    }
    let stale = false;
    keepWorkoutSession(key, until).then((state) => {
      // Never over a paused routine, or a page nobody is looking at.
      if (state !== 'ask' || stale || paused || document.visibilityState !== 'visible') return;
      setAsking(true);
      // Someone else's routine can't be paused from here, and carries on behind the question.
      if (!following) {
        pausedHere.current = true;
        pause();
      }
    });
    return () => {
      stale = true;
    };
  }, [key, until, paused, following, pause]);

  useEffect(() => () => void endWorkoutSession(), []);

  if (!asking) return null;

  const onContinue = async () => {
    setWaiting(true);
    await askForWorkoutAccess();
    setWaiting(false);
    setAsking(false);
    if (pausedHere.current) {
      pausedHere.current = false;
      resume();
    } else if (until != null) {
      // A followed routine never paused, so no change to it would start the workout.
      keepWorkoutSession(key, until);
    }
  };

  return (
    <Modal title="Your routine on the Lock Screen">
      <p className="locked-routine-text">
        Huddle can show each exercise on your Lock Screen as you get to it, even while the screen is locked.
      </p>
      <p className="locked-routine-text">
        To keep up, it runs a workout with Apple Health while a routine plays. Huddle doesn&rsquo;t read your
        health data. It saves your workouts there only if you turn that on in App settings.
      </p>
      <button type="button" className="btn btn-primary btn-lg btn-full pressable" disabled={waiting} onClick={onContinue}>
        Continue
      </button>
    </Modal>
  );
}
