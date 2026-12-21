import { useEffect, useRef, useState } from 'react';
import { exerciseImageSrc } from '../../utils/exerciseImage';
import { drawingGroups, drawingsLabel, initialsOf } from '../../utils/routineCard';

// A routine's exercises as drawings, in play order, once each (the routines list hand-off). Warm-up and
// cool-down sit apart with a gap; a Workout that repeats has the builder's orange line under it with
// "×3" on it. More than fit scroll sideways and fade at the right edge, never "+N" (Nate).
//
// Every square is cream in both themes (--exercise-art-ground, like ExerciseThumb), so a drawing never
// floats on a dark card. An exercise with no drawing (your own), or a picture that fails to load (a
// key this build doesn't ship, or offline on the web a picture never shown here: the same onError
// fallback as ExerciseThumb, never a connectivity check), shows its initials instead of a dumbbell, so
// five of your own exercises read as five things. The page's strip uses this too (`limit`), so card
// and page match (Duet, round 1).
//
// One item for a screen reader: "6 exercises: Push-up, Squat, …". The squares are hidden from it.
// `onOpen` makes a tap on the row open the routine like the rest of the card: the row has to sit above
// the card's stretched link so it can be swiped.
export default function RoutineDrawings({ routine, exerciseById, onOpen, limit = null }) {
  const scrollRef = useRef(null);
  const [fade, setFade] = useState(false);
  let groups = drawingGroups(routine);
  if (limit != null) groups = firstN(groups, limit, exerciseById);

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
  }, [routine]);

  if (groups.length === 0) return null;
  const repeats = groups.some((g) => g.repeats);
  // The frame holds the row's taps, its name for a screen reader and the fade; the row inside it
  // scrolls. The fade is an overlay on the frame, not a mask on the row, so the "×3" can sit above
  // it: it sticks to the row's right edge while the repeating part runs on past it (Duet, round 1:
  // at 390px it sat faint in the fade, at 320px it scrolled out of sight).
  return (
    <div
      className={['routine-drawings', fade && 'routine-drawings--fade', limit != null && 'routine-drawings--strip']
        .filter(Boolean)
        .join(' ')}
      role="img"
      aria-label={drawingsLabel(routine)}
      onClick={onOpen}
      data-testid="routine-drawings"
    >
      <div ref={scrollRef} className={`routine-drawings-scroll${repeats ? ' routine-drawings-scroll--repeats' : ''}`}>
        {groups.map((group) => (
          <span
            key={group.section}
            className={`routine-drawings-group${group.repeats ? ' routine-drawings-group--repeats' : ''}`}
            aria-hidden="true"
          >
            {group.items.map((item) => (
              <Drawing key={item.exerciseId} item={item} exercise={exerciseById?.get(item.exerciseId)} />
            ))}
            {group.repeats && <b className="routine-drawings-times">×{group.repeats}</b>}
          </span>
        ))}
      </div>
    </div>
  );
}

// The first n drawings, in the routine's order, preferring exercises that have a picture: a strip
// this short (the shared page's cover) read as broken with an initials tile beside two drawings (Duet
// loop 4 round 2). Initials only fill in when fewer than n have one.
function firstN(groups, n, exerciseById) {
  const items = groups.flatMap((g) => g.items);
  const pictured = items.filter((item) => exerciseImageSrc(exerciseById?.get(item.exerciseId)));
  const chosen = new Set([...new Set([...pictured, ...items])].slice(0, n));
  return groups
    .map((g) => ({ ...g, items: g.items.filter((item) => chosen.has(item)), repeats: null }))
    .filter((g) => g.items.length > 0);
}

function Drawing({ item, exercise }) {
  const src = exerciseImageSrc(exercise);
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = src && failedSrc !== src;
  return (
    <span className="routine-drawing" data-drawing={showImage ? 'image' : 'initials'}>
      {showImage ? (
        <img src={src} alt="" width={44} height={44} loading="lazy" decoding="async" onError={() => setFailedSrc(src)} />
      ) : (
        initialsOf(exercise?.name ?? item.name)
      )}
    </span>
  );
}
