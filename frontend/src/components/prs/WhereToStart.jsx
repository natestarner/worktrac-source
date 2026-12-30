import { useNavigate } from 'react-router-dom';
import { useExercises } from '../../hooks/useExercises';
import { useExerciseScreen } from '../log/useExerciseScreen';
import { EXERCISE_SEARCH_PATH, keptSearchState } from '../log/searchRoute';
import { FIRST_PR_NAMES, starterExercises } from '../log/starterExercises';
import Button from '../shared/Button';
import ExerciseThumb from '../shared/ExerciseThumb';

// PRs before the first set: one easy question, and a tap that opens the exercise ready to log (Nate, 2026-12-30,
// "Pick your first one"; a made-up record marked "Example" was turned down). `name` is said when somebody else in the
// household could be meant. `trained`: they have worked out, with nothing a record can be made of yet (a timed routine
// without its reps), so nothing here may call this their start or their first set. A device that has no exercise list yet has only the button.
export default function WhereToStart({ name, trained = false }) {
  const navigate = useNavigate();
  const { exercises } = useExercises();
  const { openExercise } = useExerciseScreen();
  const picks = starterExercises(exercises, FIRST_PR_NAMES);
  const ask = name ? `Where will ${name} start?` : 'Where will you start?';
  const title = trained ? `Set ${name ? `${name}’s` : 'your'} first PR` : ask;
  const line = trained ? 'Pick one, log a set, and there’s a number to beat.' : 'Pick one and log your first set.';
  return (
    <section className="first-pick" aria-labelledby="first-pick">
      <h2 id="first-pick">{title}</h2>
      <p>{picks.length > 0 ? line : 'Log a set, and your PRs start here.'}</p>
      {picks.length > 0 && (
        <ul>
          {picks.map((exercise) => (
            <li key={exercise.id}>
              <button type="button" className="first-pick-one pressable" onClick={() => openExercise(exercise.id)}>
                <ExerciseThumb exercise={exercise} />
                <span>{exercise.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {picks.length > 0 ? (
        <Button variant="ghost" onClick={() => navigate(EXERCISE_SEARCH_PATH, { state: keptSearchState('', 0) })}>
          Or search all exercises
        </Button>
      ) : (
        <Button variant="primary" onClick={() => navigate('/app/log')}>
          Log a set
        </Button>
      )}
    </section>
  );
}
