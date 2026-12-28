import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';
import { useSideScroll } from '../../hooks/useSideScroll';
import { exercisesText, keepNumbersWithWords } from '../../utils/routineCard';
import { setsLabel } from '../../utils/timedSteps';
import ExploreCard, { drawnFirst, RoutineExploreCard } from '../routines/ExploreCard';
import TypeLine from '../routines/TypeLine';
import { doItAgainPath, workoutWhen } from '../routines/lastWorkout';
import { NEW_ROUTINE_PATH, sharedRoutinePath } from '../routines/routineRoutes';
import { routineFromShared } from '../routines/sharedRoutine';
import IconButton from '../shared/IconButton';
import ScrollArrows from '../shared/ScrollArrows';
import Skeleton from '../shared/Skeleton';
import { IconClose } from '../shared/icons';

// As tall as a card with a cover photo, so the exercises beneath stay where they are when Explore's cards arrive.
const WAITING_CARD = { flex: '0 0 min(250px, 78%)', aspectRatio: '16 / 9', boxSizing: 'content-box', paddingBottom: 117 };

// The top of the Log page for someone with no routine yet (Nate, 2026-12-27: "B. Shelf on Log", then "A. First on
// the shelf"): Explore's ready-made workouts, led by their own last workout from the day after it, and the way to
// make one of their own. Gone for good once they have a routine, or close it (LogTab). `shelf` is useReadyMade's.
export default function ReadyMadeShelf({ shelf, personId, onDismiss }) {
  const { again, readyMade, pending } = shelf;
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  const rowRef = useRef(null);
  const scroll = useSideScroll(rowRef, readyMade.length + (again ? 1 : 0), `log-shelf:${personId}`);
  const open = (path) => {
    keepPlace();
    navigate(path, { state: { from: 'log' } });
  };
  const title = !again ? 'Try a ready-made workout' : readyMade.length > 0 ? 'Do it again, or try another' : 'Do it again';

  return (
    <section className="log-shelf" aria-labelledby="log-shelf-title">
      <div className="log-shelf-head">
        <h2 id="log-shelf-title" className="log-shelf-title">
          {title}
        </h2>
        <ScrollArrows scroll={scroll} noun="workouts" />
        <IconButton onClick={onDismiss} label="Dismiss" icon={IconClose} size={18} />
      </div>
      <div className={`explore-row-frame${scroll.right ? ' explore-row-frame--fade' : ''}`}>
        {/* A new row when their workout arrives after Explore's cards: the browser keeps a snapped row on the card it was
            at, so the first one would come in out of sight to the left. */}
        <div key={again ? 'again' : 'ready-made'} ref={rowRef} className="explore-row">
          {again && (
            <ExploreCard
              testId="do-it-again"
              pictures={drawnFirst(again.exercises, 3)}
              type={<TypeLine className="type-line--cover type-line--explore" tags={[workoutWhen(again.session.startedAt)]} />}
              name={again.routine.name}
              facts={againFacts(again)}
              onOpen={() => open(doItAgainPath(again.session.id))}
            />
          )}
          {readyMade.map((shared) => (
            <RoutineExploreCard key={shared.code} {...routineFromShared(shared)} onOpen={() => open(sharedRoutinePath(shared.code))} />
          ))}
          {pending && [0, 1].map((i) => <Skeleton key={i} height="auto" radius="var(--radius-xl)" style={WAITING_CARD} />)}
        </div>
      </div>
      <p className="log-shelf-own">
        Or{' '}
        <button type="button" className="log-shelf-link pressable" onClick={() => navigate(NEW_ROUTINE_PATH)}>
          make your own routine
        </button>
      </p>
    </section>
  );
}

function againFacts({ routine, sets }) {
  return {
    lead: keepNumbersWithWords(exercisesText(routine.exercises.length)),
    rest: sets > 0 ? [keepNumbersWithWords(setsLabel(sets))] : [],
  };
}
