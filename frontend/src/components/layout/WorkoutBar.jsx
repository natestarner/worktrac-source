import { useBarSwipe } from '../../hooks/useBarSwipe';
import { useLastExercise } from '../../hooks/useLastExercise';
import { startedLabel } from '../../utils/datetime';
import { useOpenExercise } from '../log/useOpenExercise';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import BarRest from './BarRest';

// The session bar's contents in a workout without a routine, drawn like the routine's (RoutineBar.jsx) and the
// timed player's (Nate, 2026-12-26): the exercise logged last, how many sets of it, when the workout started,
// and the rest clock. A tap or a swipe up goes back to that exercise.
//
// Before the first set (a note opens a workout too) there is no exercise to show or go back to, so it says
// "Workout in progress".
//
// Like RoutineBar it draws no box of its own, and its height never changes: SessionBar owns that.
export default function WorkoutBar({ personId, session, rest, onEnd }) {
  const last = useLastExercise(personId, session);
  const openExercise = useOpenExercise();
  const open = () => last && openExercise(last.exerciseId);
  const swipe = useBarSwipe({ onUp: open });
  const started = session.startedAt ? startedLabel(session.startedAt) : null;

  return (
    <div className="playing-bar-row routine-bar" {...swipe}>
      {last ? (
        <>
          <span className="playing-bar-thumb" aria-hidden="true">
            <ExerciseThumb exercise={last.exercise} />
          </span>
          {/* Named for what it does, with its words as the description, as in RoutineBar. */}
          <button
            type="button"
            className="playing-bar-main"
            onClick={open}
            aria-label="Open this exercise"
            aria-describedby="workout-bar-title workout-bar-detail"
          >
            <span className="playing-bar-title" id="workout-bar-title">{last.exerciseName}</span>
            {/* Two pieces, so a narrow bar drops the time whole instead of cutting it off (index.css). */}
            <span className="playing-bar-detail workout-bar-detail" id="workout-bar-detail">
              <span>{last.sets === 0 ? 'Warming up' : `${last.sets} ${last.sets === 1 ? 'set' : 'sets'}`}</span>{' '}
              {started && <span>{'\u00b7 '}since {started}</span>}
            </span>
          </button>
        </>
      ) : (
        <span className="playing-bar-main">
          <span className="playing-bar-title">Workout in progress</span>
          {started && <span className="playing-bar-detail">Started {started}</span>}
        </span>
      )}
      {rest && <BarRest rest={rest} />}
      {/* Muted: an accent color here would compete with "Log set" a few pixels above. Shortened on a phone,
          where the exercise's name needs the room. Ending closes someone's workout, so a member watching a
          sibling's can't. */}
      <ReadOnlyWrap personId={personId}>
        <Button variant="ghost" size="sm" onClick={onEnd} className="workout-bar-end" aria-label="End workout">
          End<span className="workout-bar-end-what">&nbsp;workout</span>
        </Button>
      </ReadOnlyWrap>
    </div>
  );
}
