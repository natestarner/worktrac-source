import { useState } from 'react';
import { exerciseIconOf, exerciseImageSources } from '../../utils/exerciseImage';
import ExerciseIconArt from './ExerciseIconArt';
import { IconDumbbell } from './icons';

// An exercise's square thumbnail: its drawing on the cream ground the set was drawn for, or, when it
// has none, the app's dumbbell on that same ground so every row lines up.
//
// A household's own exercise can wear a simple icon instead (ExerciseIconArt): drawn here, no file.
//
// The placeholder is the dumbbell rather than an initial on purpose: the person switcher already
// draws people as initials, and a letter tile nobody asked for would read as a person. Initials show
// only when somebody chose them for that exercise. It is also what a row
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
//
// `large` (the player's big picture, Duet loop 4) tries the 512px drawing first, then the 168px one
// every list draws, then the dumbbell: each failure moves to the next file. It loads at once, since
// it is the one picture on that screen.
export default function ExerciseThumb({ exercise, large = false }) {
  const sources = exerciseImageSources(exercise, { large });
  const [failed, setFailed] = useState([]);
  const src = sources.find((s) => !failed.includes(s));
  const icon = exerciseIconOf(exercise);
  if (icon) {
    return (
      <span className="exercise-thumb" aria-hidden="true" data-thumb="icon">
        <ExerciseIconArt iconKey={icon.key} name={exercise.name} />
      </span>
    );
  }
  return (
    <span className="exercise-thumb" aria-hidden="true" data-thumb={src ? 'image' : 'placeholder'}>
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          width={large ? 512 : 56}
          height={large ? 512 : 56}
          loading={large ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed((f) => [...f, src])}
        />
      ) : (
        <IconDumbbell size={26} />
      )}
    </span>
  );
}
