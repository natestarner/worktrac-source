import { useLocation } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useBarSwipe } from '../../hooks/useBarSwipe';
import { useMultiTapGuard } from '../../hooks/useMultiTapGuard';
import { stepExercise } from '../../utils/routineProgress';
import { useExerciseScreen } from '../log/useExerciseScreen';
import { useOpenExercise } from '../log/useOpenExercise';
import { exercisePath, isLogScreenPath } from '../log/searchRoute';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import { IconCheck, IconChevronRight } from '../shared/icons';
import BarRest from './BarRest';

// The session bar's contents while a self-paced routine runs, drawn like the timed player's mini
// player (timed/PlayingBar.jsx; Nate, 2026-12-24: the two should look and feel the same): the
// exercise's picture and name, where the routine is and what is next, the rest clock, and Next.
// It draws no box of its own: SessionBar owns that, its height and what it reserves.
//
// Different from the timed one on purpose: the button is Next, since there is no countdown to pause,
// and the line along the top stays the rest, as in a workout without a routine.
//
// A tap on it opens the exercise the routine is on (from another tab, back to Log; already there, up
// to its top), and a swipe up does the same. Next on another tab moves the routine on and STAYS on
// that tab, as the timed bar's button does.
//
// `rest` is SessionBar's reading of the rest timer, or null. `onEndWorkout` is null with no workout
// under way yet (a routine started, nothing logged).
export default function RoutineBar({ run, rest, personId, onFinish, onEndWorkout }) {
  const { nextExerciseInRoutine, setLastLogPath } = useAppState();
  const { exerciseId, openExercise, switchExercise } = useExerciseScreen();
  const openAsStep = useOpenExercise({ step: true });
  const { pathname } = useLocation();
  const isRepeat = useMultiTapGuard();
  const { routine, index, progress, catalog } = run;
  const total = routine.exercises.length;
  const step = routine.exercises[Math.min(index, total - 1)];
  const next = progress.nextIndex == null ? null : routine.exercises[progress.nextIndex];
  const allDone = progress.done.every(Boolean);
  // Every set planned for this step is in, so Next is what's left to do here: it takes the soft tint
  // Finish does. Only with a planned number of sets: without one, nobody but the person knows. In a superset or
  // circuit that is each round's set.
  const stepDone = progress.ready ?? (progress.sets[index]?.of != null && progress.done[index]);
  const onLog = isLogScreenPath(pathname);

  const openStep = () => step && openAsStep(step.exerciseId);

  function handleNext(e) {
    if (isRepeat(e)) return;
    if (!next) {
      onFinish();
      return;
    }
    nextExerciseInRoutine(progress.nextIndex);
    if (!onLog) setLastLogPath(exercisePath(next.exerciseId));
    else if (exerciseId != null) switchExercise(next.exerciseId);
    else openExercise(next.exerciseId);
  }

  const swipe = useBarSwipe({ onUp: openStep });

  return (
    <div className={`playing-bar-row routine-bar${onLog ? ' routine-bar--on-log' : ''}`} {...swipe}>
      <span className="playing-bar-thumb" aria-hidden="true">
        <ExerciseThumb exercise={stepExercise(step, catalog)} />
      </span>
      {/* Named for what it does, with the words it shows as its description: a name holding the
          exercise's would be a second "Bench Press" button beside the one in the routine card. */}
      <button
        type="button"
        className="playing-bar-main"
        onClick={openStep}
        aria-label="Open this exercise"
        aria-describedby="routine-bar-title routine-bar-detail"
      >
        <span className="playing-bar-title" id="routine-bar-title">{step?.exerciseName}</span>
        <span className="playing-bar-detail" id="routine-bar-detail">
          <span className="routine-bar-routine">{routine.name} · </span>{' '}
          {/* Going around a group, "3 of 8" would count back and forth; the card says the round. */}
          {!progress.round && `${Math.min(index + 1, total)} of ${total} · `}
          {next ? `Next: ${next.exerciseName}` : allDone ? 'All done' : 'Last one'}
        </span>
      </button>
      {rest && <BarRest rest={rest} />}
      {/* Next at every size. Once everything is done it is Finish, since the card's Finish routine can
          be scrolled away, as it is after the last set on a phone on its side. In between, on the last
          exercise with one still to do, wide screens leave it out on Log (index.css). */}
      <button
        type="button"
        className={`routine-bar-next pressable${allDone ? ' routine-bar-next--done' : next ? (stepDone ? ' routine-bar-next--ready' : '') : ' routine-bar-next--last'}`}
        aria-label={next ? 'Next exercise' : 'Finish routine'}
        onClick={handleNext}
      >
        {next ? 'Next' : 'Finish'}
        {allDone ? <IconCheck size={17} /> : <IconChevronRight size={17} />}
      </button>
      {/* No room for it on a phone (index.css): there, End routine on Log ends the workout too. All
          done, Finish takes its place, since both open the same sheet. */}
      {onEndWorkout && !allDone && (
        <ReadOnlyWrap personId={personId}>
          <Button variant="ghost" size="sm" onClick={onEndWorkout} className="routine-bar-end">
            End workout
          </Button>
        </ReadOnlyWrap>
      )}
    </div>
  );
}
