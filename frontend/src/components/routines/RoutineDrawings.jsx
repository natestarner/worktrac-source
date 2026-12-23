import { useEffect, useRef, useState } from 'react';
import { exerciseIconOf, exerciseImageSrc, hasExercisePicture } from '../../utils/exerciseImage';
import { INITIALS_ICON } from '../../utils/exerciseIcons';
import ExerciseIconArt from '../shared/ExerciseIconArt';
import { IconRepeat } from '../shared/icons';
import { drawingGroups, drawingsLabel, initialsOf } from '../../utils/routineCard';

// A routine's exercises as drawings, in play order, once each (the routines list hand-off). Warm-up and
// cool-down sit apart with a gap; a Workout that repeats has the builder's orange line under it, broken
// in the middle by a repeat icon and the count (Duet loop 5, N3). More than fit scroll sideways and fade at the right edge, never "+N" (Nate).
//
// Every square is cream in both themes (--exercise-art-ground, like ExerciseThumb), so a drawing never
// floats on a dark card. An exercise with no picture (one of your own nobody chose one for), or a picture that fails to load (a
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
  const repeatsRef = useRef(null);
  const [fade, setFade] = useState(false);
  let groups = drawingGroups(routine);
  if (limit != null) groups = firstN(groups, limit, exerciseById);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const update = () => {
      setFade(el.scrollWidth - el.clientWidth - el.scrollLeft > 2);
      // The count sits in the middle of the part of the round you can SEE, so a round wider than the
      // card keeps it on screen while it scrolls (N3: the old sticky "×3" did this at the edge).
      const group = repeatsRef.current;
      if (group) {
        const start = Math.max(group.offsetLeft, el.scrollLeft);
        const end = Math.min(group.offsetLeft + group.offsetWidth, el.scrollLeft + el.clientWidth);
        const mid = end > start ? (start + end) / 2 - group.offsetLeft : group.offsetWidth / 2;
        group.style.setProperty('--rep-x', `${Math.round(mid)}px`);
      }
    };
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
  // scrolls. The fade is an overlay on the frame, not a mask on the row, so the count can sit above it.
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
            ref={group.repeats ? repeatsRef : undefined}
            className={`routine-drawings-group${group.repeats ? ' routine-drawings-group--repeats' : ''}`}
            aria-hidden="true"
          >
            {group.items.map((item) => (
              <Drawing key={item.exerciseId} item={item} exercise={exerciseById?.get(item.exerciseId)} />
            ))}
            {group.repeats && (
              <b className="routine-drawings-times">
                <IconRepeat size={12} />
                {group.repeats}
              </b>
            )}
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
  const pictured = items.filter((item) => hasExercisePicture(exerciseById?.get(item.exerciseId)));
  const chosen = new Set([...new Set([...pictured, ...items])].slice(0, n));
  return groups
    .map((g) => ({ ...g, items: g.items.filter((item) => chosen.has(item)), repeats: null }))
    .filter((g) => g.items.length > 0);
}

// One square on its own: a row of the update sheet (RoutineUpdate.jsx).
export function Drawing({ item, exercise }) {
  const src = exerciseImageSrc(exercise);
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = src && failedSrc !== src;
  const icon = exerciseIconOf(exercise);
  if (icon && icon.key !== INITIALS_ICON) {
    return (
      <span className="routine-drawing" data-drawing="icon">
        <ExerciseIconArt iconKey={icon.key} />
      </span>
    );
  }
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
