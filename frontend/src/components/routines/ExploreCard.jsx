import ExerciseThumb from '../shared/ExerciseThumb';
import Facts from '../shared/Facts';
import Skeleton from '../shared/Skeleton';
import { hasExercisePicture } from '../../utils/exerciseImage';
import { routineFacts } from '../../utils/routineCard';
import { routineTags } from '../../utils/workoutType';
import { programFacts, programPicture } from '../programs/sharedProgram';
import CoverPicture from '../covers/CoverPicture';
import TypeLine from './TypeLine';

// A card on the dark brand cover (Duet loop 5, N12, option 3): its creator's photo across the top, or cream
// drawing tiles without one, what kind of workout it is, the name and
// a plain facts line with the length (or size) in amber, Timed or Self-paced, and the equipment. No
// Start or ⋯: it isn't the person's routine until they add it. The Log page's shelf shows the same ones, and "Do it
// again" in the same card (log/ReadyMadeShelf.jsx).
//
// A tap or click ANYWHERE on it opens the routine's page (N9). The handler is on the card, and the
// name's button (the keyboard's and a screen reader's way in) has none of its own, so its click
// bubbles to the card once. The card holds no other control, so nothing else can be swallowed.
//
// With no `onOpen` it is a picture of the card: the cover photo editor's preview (CoverSheet), which gives its
// own `photo` to move about.
export default function ExploreCard({ cover, photo = null, pictures, type, name, facts, added, onOpen, testId = 'explore-card' }) {
  const drawings = (
    <div className="explore-card-pictures" aria-hidden="true">
      {pictures.map((exercise) => (
        <ExerciseThumb key={exercise.id} exercise={exercise} />
      ))}
    </div>
  );
  return (
    <div className={`explore-card${onOpen ? ' pressable' : ' explore-card--preview'}`} data-testid={testId} onClick={onOpen}>
      {photo ?? <CoverPicture cover={cover} size="small" className="explore-card-photo" fallback={drawings} />}
      {type}
      {onOpen ? (
        <h3 className="explore-card-name">
          <button type="button" className="explore-card-open">
            {name}
          </button>
        </h3>
      ) : (
        <p className="explore-card-name">{name}</p>
      )}
      <p className="explore-card-facts">
        <Facts parts={[<span key="lead" className="explore-card-lead">{facts.lead}</span>, ...facts.rest.map(whole)]} />
      </p>
      {added && <div className="explore-card-added">{added}</div>}
    </div>
  );
}

// "No equipment" goes to the next line whole. A list of equipment may break where it likes.
const whole = (fact) => (fact.includes(',') ? fact : fact.replaceAll(' ', '\u00a0'));

const TYPE_LINE = 'type-line--cover type-line--explore';

export function RoutineExploreCard({ routine, exerciseById, ...card }) {
  const exercises = [...new Set(routine.exercises.map((step) => step.exerciseId))].map((id) => exerciseById.get(id)).filter(Boolean);
  return (
    <ExploreCard
      cover={routine.cover}
      pictures={drawnFirst(exercises, 3)}
      type={<TypeLine fit className={TYPE_LINE} tags={routineTags(routine, (id) => exerciseById.get(id))} />}
      name={routine.name}
      facts={routineFacts(routine, exerciseById)}
      {...card}
    />
  );
}

// Four tiles for a program, one from each of its first workouts, and its equipment beside the word, because the
// facts line is its length. `opened` as programFromShared has it: { program, routines, exerciseById }.
export function ProgramExploreCard({ opened, ...card }) {
  const { program, routines, exerciseById } = opened;
  const facts = programFacts(opened, { short: true });
  const pictured = programPicture(routines, 12).exercises.map((s) => exerciseById.get(s.exerciseId)).filter(Boolean);
  return (
    <ExploreCard
      cover={program.cover}
      pictures={drawnFirst(pictured, 4)}
      type={<TypeLine fit className={TYPE_LINE} tags={['Program', facts.equipment].filter(Boolean)} />}
      name={program.name}
      facts={facts}
      {...card}
    />
  );
}

// As tall as a card with a cover photo, so what is beneath stays where it is when the cards arrive.
const WAITING_CARD = { flex: '0 0 min(250px, 78%)', aspectRatio: '16 / 9', boxSizing: 'content-box', paddingBottom: 117 };

export function WaitingCards() {
  return [0, 1].map((i) => <Skeleton key={i} height="auto" radius="var(--radius-xl)" style={WAITING_CARD} />);
}

export function drawnFirst(exercises, limit) {
  return [...exercises.filter((e) => hasExercisePicture(e)), ...exercises.filter((e) => !hasExercisePicture(e))].slice(0, limit);
}
