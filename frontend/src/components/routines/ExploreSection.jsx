import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGallery } from '../../hooks/useGallery';
import { routineMeta } from '../../utils/routineCard';
import { isTimedRoutine } from '../../utils/timedSteps';
import Card from '../shared/Card';
import ExerciseThumb from '../shared/ExerciseThumb';
import SectionLabel from '../shared/SectionLabel';
import { routineFromShared } from './sharedRoutine';
import { sharedRoutinePath } from './routineRoutes';

// Explore (Duet loop 2, A): Huddle's own routines, a section at the top of the Routines tab rather
// than a tab of its own. Hidden entirely until the gallery has a routine switched on (GET /api/gallery
// answers with none), so a household never sees an empty shelf.
//
// The creator's cover is their photo at /gallery/<key>.webp, cropped to the box (object-fit: cover)
// around the creator's own focus point; with no photo for that key (or one that fails to load) it is a
// plain cover in Huddle's colours with the creator's name. A card opens the routine's shared page,
// where Add makes the person's own copy. Read from the warmed gallery (offlineCacheWarm), so it shows
// as last read in every mode; with nothing held it shows nothing, as when nothing is switched on.
export default function ExploreSection() {
  const { creator, routines } = useGallery();
  const navigate = useNavigate();
  if (!creator || routines.length === 0) return null;

  return (
    <section className="explore" aria-label="Explore">
      <SectionLabel>Explore</SectionLabel>
      <CreatorCover creator={creator} />
      <div className="explore-row">
        {routines.map((shared) => (
          <ExploreCard key={shared.code} shared={shared} onOpen={() => navigate(sharedRoutinePath(shared.code))} />
        ))}
      </div>
    </section>
  );
}

function CreatorCover({ creator }) {
  const [failed, setFailed] = useState(false);
  const src = /^[a-z0-9-]{1,40}$/.test(creator.key ?? '') ? `/gallery/${creator.key}.webp` : null;
  const showPhoto = src && !failed;
  return (
    <div className={`explore-cover${showPhoto ? '' : ' explore-cover--plain'}`}>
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
function ExploreCard({ shared, onOpen }) {
  const { routine, exerciseById } = routineFromShared(shared);
  const firstFour = [...exerciseById.values()].slice(0, 4);
  return (
    <Card className="explore-card" data-testid="explore-card">
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>
          {routine.name}
        </button>
      </h3>
      {isTimedRoutine(routine) && (
        <div className="routine-card-tags">
          <span className="routine-tag">Timed</span>
        </div>
      )}
      <div className="routine-card-meta">{routineMeta(routine)}</div>
      <div className="explore-card-pictures" aria-hidden="true">
        {firstFour.map((exercise) => (
          <ExerciseThumb key={exercise.id} exercise={exercise} />
        ))}
      </div>
    </Card>
  );
}
