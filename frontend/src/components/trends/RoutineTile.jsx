import { hasExercisePicture } from '../../utils/exerciseImage';
import { Drawing } from '../routines/RoutineDrawings';

// A routine as one square: up to four of its exercises' drawings, the ones with a picture first, as its card's are.
export default function RoutineTile({ entry, catalogById, large = false }) {
  const from = entry.routine?.exercises.length ? entry.routine.exercises : (entry.times[0]?.entries ?? []);
  const items = [...new Map(from.map((e) => [e.exerciseId, { exerciseId: e.exerciseId, name: e.exerciseName }])).values()];
  const pictured = (item) => hasExercisePicture(catalogById.get(item.exerciseId));
  const shown = [...items.filter(pictured), ...items.filter((item) => !pictured(item))].slice(0, 4);
  return (
    <span className={`routine-tile${large ? ' is-large' : ''}`} data-count={shown.length} aria-hidden="true">
      {shown.map((item) => (
        <Drawing key={item.exerciseId} item={item} exercise={catalogById.get(item.exerciseId)} />
      ))}
    </span>
  );
}
