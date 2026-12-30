import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';
import { useGallery } from '../../hooks/useGallery';
import { useSideScroll } from '../../hooks/useSideScroll';
import HuddleMark from '../shared/HuddleMark';
import ScrollArrows from '../shared/ScrollArrows';
import SectionLabel from '../shared/SectionLabel';
import { programFromShared } from '../programs/sharedProgram';
import { sharedProgramPath } from '../programs/programRoutes';
import { ProgramExploreCard, RoutineExploreCard, WaitingCards } from './ExploreCard';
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
//
// `tourAnchor` marks the first row of cards for the guided tour.
//
// `keep` goes with this page's place in the browser's history, so Back from a card comes to Explore again, where it was.
export default function ExploreSection({ owned = [], ownedPrograms = [], keep, tourAnchor }) {
  const { creator, routines, programs = [], arriving } = useGallery();
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  const open = (path) => {
    keepPlace(keep);
    navigate(path);
  };
  // A refresh on Explore, before this device has read back what it held.
  if (arriving) {
    return (
      <div className="explore-row" data-testid="explore-waiting">
        <WaitingCards />
      </div>
    );
  }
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
        <Shelf tourAnchor={tourAnchor} noun="programs" count={programs.length} head={both ? <SectionLabel>Programs</SectionLabel> : from}>
          {programs.map((shared) => (
            <ProgramExploreCard
              key={shared.code}
              opened={programFromShared(shared)}
              added={ownedPrograms.some((p) => p.shareCode === shared.code || p.sourceShareCode === shared.code) && 'In your programs'}
              onOpen={() => open(sharedProgramPath(shared.code))}
            />
          ))}
        </Shelf>
      )}
      {routines.length > 0 && (
        <Shelf tourAnchor={programs.length > 0 ? undefined : tourAnchor} noun="routines" count={routines.length} head={both ? <SectionLabel>Routines</SectionLabel> : from}>
          {routines.map((shared) => (
            <RoutineExploreCard
              key={shared.code}
              {...routineFromShared(shared)}
              added={owned.some((r) => isCopyOf(r, { code: shared.code, sharedBy: creator.name, name: shared.name })) && 'In your routines'}
              onOpen={() => open(sharedRoutinePath(shared.code))}
            />
          ))}
        </Shelf>
      )}
    </section>
  );
}

// One row of cards that scrolls sideways under its head. No scrollbar, and a fade at the right edge while there
// is more to see, as a routine card's drawings do (RoutineDrawings).
function Shelf({ head, noun, count, tourAnchor, children }) {
  const rowRef = useRef(null);
  const scroll = useSideScroll(rowRef, count);
  return (
    <div className="explore-shelf">
      <div className="explore-head">
        {head}
        <ScrollArrows scroll={scroll} noun={noun} />
      </div>
      <div className={`explore-row-frame${scroll.right ? ' explore-row-frame--fade' : ''}`} data-tour-anchor={tourAnchor}>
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
