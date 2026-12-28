import { hasExercisePicture } from '../../utils/exerciseImage';
import ExerciseThumb from '../shared/ExerciseThumb';

// A workout on the dark brand cover (Duet loop 5, N12, option 3): three cream drawing tiles
// (`tiles`: four for a program), one small line (`line`: what kind of workout it is, or whose), the name, and a plain facts line with the first fact in amber.
// Explore's cards and the Log page's shelf (log/ReadyMadeShelf.jsx).
//
// A tap or click ANYWHERE on it opens it (N9). The handler is on the card, and the name's button (the keyboard's
// and a screen reader's way in) has none of its own, so its click bubbles to the card once. The card holds no
// other control, so nothing else can be swallowed.
export default function CoverCard({ exercises, tiles = 3, line, name, facts, foot = null, onOpen, testId = 'explore-card' }) {
  const pictured = [...exercises.filter((e) => hasExercisePicture(e)), ...exercises.filter((e) => !hasExercisePicture(e))].slice(0, tiles);
  return (
    <div className="explore-card pressable" data-testid={testId} onClick={onOpen}>
      <div className="explore-card-pictures" aria-hidden="true">
        {pictured.map((exercise) => (
          <ExerciseThumb key={exercise.id} exercise={exercise} />
        ))}
      </div>
      {line}
      <h3 className="explore-card-name">
        <button type="button" className="explore-card-open">
          {name}
        </button>
      </h3>
      <p className="explore-card-facts">
        <span className="explore-card-lead">{facts.lead}</span>
        {facts.rest.map((fact) => ` · ${fact}`).join('')}
      </p>
      {foot && <div className="explore-card-added">{foot}</div>}
    </div>
  );
}
