import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGallery } from '../../hooks/useGallery';
import { routineFacts } from '../../utils/routineCard';
import { exerciseImageSrc } from '../../utils/exerciseImage';
import ExerciseThumb from '../shared/ExerciseThumb';
import HuddleMark from '../shared/HuddleMark';
import { isCopyOf, routineFromShared } from './sharedRoutine';
import { sharedRoutinePath } from './routineRoutes';

// Explore (Duet loop 2, A): Huddle's own routines. Since Duet loop 5 (N7) it is the Routines tab's
// second view, behind its "My routines | Explore" switch, which shows only while the gallery has a
// routine switched on (GET /api/gallery answers with none), so a household never sees an empty shelf.
//
// The creator's cover is their photo at /gallery/<key>.webp, cropped to the box (object-fit: cover)
// around the creator's own focus point; with no photo for that key (or one that fails to load) it is a
// plain cover with the Huddle mark and the creator's name. A card opens the routine's shared page,
// where Add makes the person's own copy. Read from the warmed gallery (offlineCacheWarm), so it shows
// as last read in every mode; with nothing held it shows nothing, as when nothing is switched on.
//
// `owned` is the person's routine list: a card whose routine they already added says "In your
// routines", matched on the link it was added from (sharedRoutine.js#isCopyOf), so a renamed copy is
// still marked (Duet loop 3, S5).
export default function ExploreSection({ owned = [] }) {
  const { creator, routines } = useGallery();
  const navigate = useNavigate();
  if (!creator || routines.length === 0) return null;

  return (
    <section className="explore" aria-label="Explore">
      {/* An h2 so the cards' h3 names don't skip a level under the screen's h1 (axe heading-order).
          Visually the switch above already says Explore. */}
      <h2 className="sr-only">Explore</h2>
      <CreatorCover creator={creator} />
      <ExploreRow>
        {routines.map((shared) => (
          <ExploreCard
            key={shared.code}
            shared={shared}
            added={owned.some((r) => isCopyOf(r, { code: shared.code, sharedBy: creator.name, name: shared.name }))}
            onOpen={() => navigate(sharedRoutinePath(shared.code))}
          />
        ))}
      </ExploreRow>
    </section>
  );
}

// The cards scroll sideways with no scrollbar, and fade at the right edge while there is more to see,
// as a routine card's drawings do (RoutineDrawings).
function ExploreRow({ children }) {
  const scrollRef = useRef(null);
  const [fade, setFade] = useState(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const update = () => setFade(el.scrollWidth - el.clientWidth - el.scrollLeft > 2);
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, []);
  return (
    <div className={`explore-row-frame${fade ? ' explore-row-frame--fade' : ''}`}>
      <div ref={scrollRef} className="explore-row">
        {children}
      </div>
    </div>
  );
}

function CreatorCover({ creator }) {
  const [failed, setFailed] = useState(false);
  const src = /^[a-z0-9-]{1,40}$/.test(creator.key ?? '') ? `/gallery/${creator.key}.webp` : null;
  const showPhoto = src && !failed;
  return (
    <div className={`explore-cover${showPhoto ? '' : ' explore-cover--plain'}`}>
      {!showPhoto && <HuddleMark size={48} hairline="transparent" className="explore-cover-mark" />}
      {showPhoto && (
        <img
          src={src}
          alt=""
          decoding="async"
          style={{ objectPosition: creator.photoFocus || '50% 50%' }}
          onError={() => setFailed(true)}
        />
      )}
      <span className="explore-cover-name">{`From ${creator.name}`}</span>
    </div>
  );
}

// A card on the dark brand cover (Duet loop 5, N12, option 3): three cream drawing tiles, the name and
// a plain facts line with the length (or size) in amber, Timed or Self-paced, and the equipment. No
// Start or ⋯: it isn't the person's routine until they add it.
//
// A tap or click ANYWHERE on it opens the routine's page (N9). The handler is on the card, and the
// name's button (the keyboard's and a screen reader's way in) has none of its own, so its click
// bubbles to the card once. The card holds no other control, so nothing else can be swallowed.
function ExploreCard({ shared, added, onOpen }) {
  const { routine, exerciseById } = routineFromShared(shared);
  const exercises = [...exerciseById.values()];
  const tiles = [...exercises.filter((e) => exerciseImageSrc(e)), ...exercises.filter((e) => !exerciseImageSrc(e))].slice(0, 3);
  const facts = routineFacts(routine, exerciseById);
  return (
    <div className="explore-card pressable" data-testid="explore-card" onClick={onOpen}>
      <div className="explore-card-pictures" aria-hidden="true">
        {tiles.map((exercise) => (
          <ExerciseThumb key={exercise.id} exercise={exercise} />
        ))}
      </div>
      <h3 className="explore-card-name">
        <button type="button" className="explore-card-open">
          {routine.name}
        </button>
      </h3>
      <p className="explore-card-facts">
        <span className="explore-card-lead">{facts.lead}</span>
        {facts.rest.map((fact) => ` · ${fact}`).join('')}
      </p>
      {added && <div className="explore-card-added">In your routines</div>}
    </div>
  );
}
