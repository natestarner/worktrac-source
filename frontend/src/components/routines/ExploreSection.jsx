import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGallery } from '../../hooks/useGallery';
import { useSideScroll } from '../../hooks/useSideScroll';
import { routineFacts } from '../../utils/routineCard';
import { routineTags } from '../../utils/workoutType';
import { hasExercisePicture } from '../../utils/exerciseImage';
import ExerciseThumb from '../shared/ExerciseThumb';
import HuddleMark from '../shared/HuddleMark';
import ScrollArrows from '../shared/ScrollArrows';
import SectionLabel from '../shared/SectionLabel';
import { programFacts, programFromShared, programPicture } from '../programs/sharedProgram';
import { sharedProgramPath } from '../programs/programRoutes';
import TypeLine from './TypeLine';
import { isCopyOf, routineFromShared } from './sharedRoutine';
import { sharedRoutinePath } from './routineRoutes';

// Explore (Duet loop 2, A): Huddle's own programs and routines. Since Duet loop 5 (N7) it is the Routines tab's
// second view, behind its "My routines | Explore" switch, which shows only while the gallery has
// anything switched on (GET /api/gallery answers with none), so a household never sees an empty shelf.
//
// A small "From Huddle" line (the mark and the creator's name) heads the cards. A card opens the
// routine's shared page,
// where Add makes the person's own copy. Read from the warmed gallery (offlineCacheWarm), so it shows
// as last read in every mode; with nothing held it shows nothing, as when nothing is switched on.
//
// `owned` and `ownedPrograms` are the person's lists: a card whose routine they already added says "In your
// routines", matched on the link it was added from (sharedRoutine.js#isCopyOf), so a renamed copy is
// still marked (Duet loop 3, S5).
//
// Programs come first, on a shelf of their own; each shelf is named only while there are both.
export default function ExploreSection({ owned = [], ownedPrograms = [] }) {
  const { creator, routines, programs = [] } = useGallery();
  const navigate = useNavigate();
  if (!creator || (routines.length === 0 && programs.length === 0)) return null;
  const both = routines.length > 0 && programs.length > 0;
  const from = <CreatorLine creator={creator} />;

  return (
    <section className="explore" aria-label="Explore">
      {/* An h2 so the cards' h3 names don't skip a level under the screen's h1 (axe heading-order).
          Visually the switch above already says Explore. */}
      <h2 className="sr-only">Explore</h2>
      {both && from}
      {programs.length > 0 && (
        <Shelf noun="programs" count={programs.length} head={both ? <SectionLabel>Programs</SectionLabel> : from}>
          {programs.map((shared) => (
            <ProgramCard
              key={shared.code}
              shared={shared}
              added={ownedPrograms.some((p) => p.shareCode === shared.code || p.sourceShareCode === shared.code)}
              onOpen={() => navigate(sharedProgramPath(shared.code))}
            />
          ))}
        </Shelf>
      )}
      {routines.length > 0 && (
        <Shelf noun="routines" count={routines.length} head={both ? <SectionLabel>Routines</SectionLabel> : from}>
          {routines.map((shared) => (
            <RoutineCard
              key={shared.code}
              shared={shared}
              added={owned.some((r) => isCopyOf(r, { code: shared.code, sharedBy: creator.name, name: shared.name }))}
              onOpen={() => navigate(sharedRoutinePath(shared.code))}
            />
          ))}
        </Shelf>
      )}
    </section>
  );
}

// One row of cards that scrolls sideways under its head. No scrollbar, and a fade at the right edge while there
// is more to see, as a routine card's drawings do (RoutineDrawings).
function Shelf({ head, noun, count, children }) {
  const rowRef = useRef(null);
  const scroll = useSideScroll(rowRef, count);
  return (
    <div className="explore-shelf">
      <div className="explore-head">
        {head}
        <ScrollArrows scroll={scroll} noun={noun} />
      </div>
      <div className={`explore-row-frame${scroll.right ? ' explore-row-frame--fade' : ''}`}>
        <div ref={rowRef} className="explore-row">
          {children}
        </div>
      </div>
    </div>
  );
}

// "From Huddle" as one small line at the top of the view (Duet loop 5, N12, Nate's option 3): the
// mark and the creator's name. It replaced an 88px cover (a photo, or the mark on the brand ground),
// which pushed the cards down for a label.
function CreatorLine({ creator }) {
  return (
    <p className="explore-from">
      <HuddleMark size={18} className="explore-from-mark" />
      <span>{`From ${creator.name}`}</span>
    </p>
  );
}

// A card on the dark brand cover (Duet loop 5, N12, option 3): three cream drawing tiles, what kind of workout
// it is, the name and
// a plain facts line with the length (or size) in amber, Timed or Self-paced, and the equipment. No
// Start or ⋯: it isn't the person's routine until they add it.
//
// A tap or click ANYWHERE on it opens the routine's page (N9). The handler is on the card, and the
// name's button (the keyboard's and a screen reader's way in) has none of its own, so its click
// bubbles to the card once. The card holds no other control, so nothing else can be swallowed.
function ExploreCard({ pictures, type, name, facts, added, onOpen }) {
  return (
    <div className="explore-card pressable" data-testid="explore-card" onClick={onOpen}>
      <div className="explore-card-pictures" aria-hidden="true">
        {pictures.map((exercise) => (
          <ExerciseThumb key={exercise.id} exercise={exercise} />
        ))}
      </div>
      {type}
      <h3 className="explore-card-name">
        <button type="button" className="explore-card-open">
          {name}
        </button>
      </h3>
      <p className="explore-card-facts">
        <span className="explore-card-lead">{facts.lead}</span>
        {facts.rest.map((fact) => ` · ${fact}`).join('')}
      </p>
      {added && <div className="explore-card-added">{added}</div>}
    </div>
  );
}

const TYPE_LINE = 'type-line--cover type-line--explore';

function RoutineCard({ shared, added, onOpen }) {
  const { routine, exerciseById } = routineFromShared(shared);
  return (
    <ExploreCard
      pictures={drawnFirst([...exerciseById.values()], 3)}
      type={<TypeLine fit className={TYPE_LINE} tags={routineTags(routine, (id) => exerciseById.get(id))} />}
      name={routine.name}
      facts={routineFacts(routine, exerciseById)}
      added={added && 'In your routines'}
      onOpen={onOpen}
    />
  );
}

// Four tiles for a program, one from each of its first workouts, and its equipment beside the word, because the
// facts line is its length.
function ProgramCard({ shared, added, onOpen }) {
  const opened = programFromShared(shared);
  const facts = programFacts(opened, { short: true });
  const pictured = programPicture(opened.routines, 12).exercises.map((s) => opened.exerciseById.get(s.exerciseId)).filter(Boolean);
  return (
    <ExploreCard
      pictures={drawnFirst(pictured, 4)}
      type={<TypeLine fit className={TYPE_LINE} tags={['Program', facts.equipment].filter(Boolean)} />}
      name={shared.name}
      facts={facts}
      added={added && 'In your programs'}
      onOpen={onOpen}
    />
  );
}

function drawnFirst(exercises, limit) {
  return [...exercises.filter((e) => hasExercisePicture(e)), ...exercises.filter((e) => !hasExercisePicture(e))].slice(0, limit);
}
