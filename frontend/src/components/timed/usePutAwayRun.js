import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useUI } from '../../context/UIContext';
import { endWorkoutNow, liveWorkoutHasSets } from '../../lib/endWorkout';

// Ends this device's timed routine with nothing saved, for everyone doing it here: the review's
// Discard, and the player's End before anything was done.
// `client`: the caller's query client, for whether anything was logged in the workout.
export function usePutAwayRun(client) {
  const play = useTimedPlay();
  const { run } = play;
  const { endRoutineFor, setRestTimer } = useAppState();
  const { clearRestTimer } = useUI();

  return () => {
    for (const p of run.people.filter((person) => !person.away)) {
      endRoutineFor(p.personId, p.runKey);
      // The workout this routine opened goes with it while nothing is in it (Duet run, Dec 8:
      // everyone was left with "Workout in progress · Nothing logged"). One that was already
      // under way, or holds a set logged by hand, is left running.
      if (p.freshWorkout && !liveWorkoutHasSets(p.personId, client)) {
        endWorkoutNow(
          p.personId,
          { clearRestTimer, clearAppRestTimer: () => setRestTimer({ personId: p.personId }) },
          client,
        );
      }
    }
    // Ended first when it is still playing, so a family's other phones hear that it is over.
    play.clear({ ended: true });
  };
}
