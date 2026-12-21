import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGallery } from '../../hooks/useGallery';
import { routineMeta } from '../../utils/routineCard';
import { isTimedRoutine } from '../../utils/timedSteps';
import Card from '../shared/Card';
import ExerciseThumb from '../shared/ExerciseThumb';
import HuddleMark from '../shared/HuddleMark';
import SectionLabel from '../shared/SectionLabel';
import { routineFromShared } from './sharedRoutine';
import { sharedRoutinePath } from './routineRoutes';

// Explore (Duet loop 2, A): Huddle's own routines, a section of the Routines tab rather than a tab of
// its own: on top while the person has no routines, below their list once they have one
// (RoutinesTab; round 1). Hidden entirely until the gallery has a routine switched on (GET /api/gallery
// answers with none), so a household never sees an empty shelf.
//
// The creator's cover is their photo at /gallery/<key>.webp, cropped to the box (object-fit: cover)
// around the creator's own focus point; with no photo for that key (or one that fails to load) it is a
// plain cover with the Huddle mark and the creator's name. A card opens the routine's shared page,
// where Add makes the person's own copy. Read from the warmed gallery (offlineCacheWarm), so it shows
// as last read in every mode; with nothing held it shows nothing, as when nothing is switched on.
//
// `owned` is the person's routine list: a card whose routine they already added says "In your
// routines". Matched by name and where it came from (a copy keeps the original's name and is marked
// with the creator's name), so a copy they renamed is not marked; Add still opens it then.
export default function ExploreSection({ owned = [] }) {
  const { creator, routines } = useGallery();
  const navigate = useNavigate();
  if (!creator || routines.length === 0) return null;

  const added = new Set(owned.filter((r) => r.sourceName === creator.name).map((r) => r.name));
  return (
    <section className="explore" aria-label="Explore">
      {/* An h2 so the cards' h3 names don't skip a level under the screen's h1 (axe heading-order). */}
      <SectionLabel as="h2" className="explore-label">
        Explore
      </SectionLabel>
      <CreatorCover creator={creator} />
      <ExploreRow>
        {routines.map((shared) => (
          <ExploreCard
            key={shared.code}
            shared={shared}
            added={added.has(shared.name)}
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

// A card in the list's style (name, tags, meta, the first pictures), without Start or ⋯: it isn't the
// person's routine until they add it. The whole card opens the routine's page.
function ExploreCard({ shared, added, onOpen }) {
  const { routine, exerciseById } = routineFromShared(shared);
  const firstFour = [...exerciseById.values()].slice(0, 4);
  return (
    <Card className="explore-card" data-testid="explore-card">
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>
          {routine.name}
        </button>
      </h3>
      <div className="routine-card-meta">
        {isTimedRoutine(routine) && <span className="routine-tag">Timed</span>}
        <span>{routineMeta(routine)}</span>
      </div>
      {added && <div className="explore-card-added">In your routines</div>}
      <div className="explore-card-pictures" aria-hidden="true">
        {firstFour.map((exercise) => (
          <ExerciseThumb key={exercise.id} exercise={exercise} />
        ))}
      </div>
    </Card>
  );
}
