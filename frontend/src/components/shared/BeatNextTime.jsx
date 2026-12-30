import { useExercises } from '../../hooks/useExercises';
import { formatSetSpaced } from '../../utils/formatSet';
import { beatText } from '../../utils/numbersToBeat';
import ExerciseThumb from './ExerciseThumb';

// "Beat these next time", under a finished workout's card: what to come back for, one line a lift with the set to
// beat at its end (Nate, 2026-12-30). Which lifts, and which set: utils/numbersToBeat.js. Nothing here takes a tap.
export default function BeatNextTime({ toBeat }) {
  const { exercises } = useExercises();
  if (!toBeat) return null;
  return (
    <section className="beat-next" aria-labelledby="beat-next">
      <h3 id="beat-next">{toBeat.lifts.length === 1 ? 'Beat this next time' : 'Beat these next time'}</h3>
      <p>{beatText(toBeat)}</p>
      <ul>
        {toBeat.lifts.map((lift) => (
          <li key={lift.exerciseId}>
            <ExerciseThumb exercise={exercises.find((e) => String(e.id) === String(lift.exerciseId)) ?? { name: lift.name }} />
            <span className="beat-next-lift">
              <strong>{lift.name}</strong>
              <span>Today {formatSetSpaced(lift.today)}</span>
            </span>
            <span className="beat-next-set">{formatSetSpaced(lift.set)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
