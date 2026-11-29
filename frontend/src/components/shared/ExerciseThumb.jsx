import { useState } from 'react';
import { exerciseImageSrc } from '../../utils/exerciseImage';
import { IconDumbbell } from './icons';

// An exercise's square thumbnail: its drawing on the cream ground the set was drawn for, or, when it
// has none, the app's dumbbell on that same ground so every row lines up.
//
// The placeholder is the dumbbell rather than an initial on purpose: the person switcher already
// draws people as initials, and a letter tile here would read as a person. It is also what a row
// falls back to when its file fails to load -- a key this build doesn't ship, or, offline on the web,
// a picture this device has never shown (they are cached as seen, not precached: vite.config.js) --
// so a missing image is never a broken-image glyph or an empty hole. That offline case is on
// resilience.md's register.
//
// Decoration only: aria-hidden, empty alt. The row's accessible name is the exercise's name and
// must stay exactly that (ExerciseSearchResults' header).
//
// `loading="lazy"` + `decoding="async"` with a fixed box: the search screen can draw the whole
// library at once, and neither the images' download nor their decode may hold up that render or
// shift the rows when they arrive.
export default function ExerciseThumb({ exercise }) {
  const src = exerciseImageSrc(exercise);
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = src && failedSrc !== src;
  return (
    <span className="exercise-thumb" aria-hidden="true" data-thumb={showImage ? 'image' : 'placeholder'}>
      {showImage ? (
        <img src={src} alt="" width={56} height={56} loading="lazy" decoding="async" onError={() => setFailedSrc(src)} />
      ) : (
        <IconDumbbell size={26} />
      )}
    </span>
  );
}
