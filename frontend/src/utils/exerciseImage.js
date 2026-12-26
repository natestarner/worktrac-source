import { exerciseIcon, INITIALS_ICON } from './exerciseIcons';

// An exercise's picture, as the catalog carries it (`exercise.imageKey`, backend V110/V111): a key such
// as "barbell-bench-press", or null. A household's own exercise has one once somebody chose it, either a
// library drawing's key or a simple icon's (utils/exerciseIcons.js), which has no file.
//
// The server sends a key, never a URL, and the app builds the only path it uses from it: its own
// bundled file, public/exercise-images/<key>.webp, never the API. The App Store app has every file on
// the device; the web app's service worker keeps each one the first time it is shown (vite.config.js,
// runtimeCaching), so offline on the web a picture never shown before is the placeholder below.
// Nothing here branches on connectivity.
//
// Anything that is not a plain key reads as "no image": an exercise nobody chose one for (null), a catalog
// cached before the field existed (absent), or a malformed value. A well-formed key this build does
// not ship (a newer server's, met by an older installed app) is the <img>'s onError: the row falls
// back to the same placeholder (components/shared/ExerciseThumb.jsx).

const IMAGE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function exerciseImageSrc(exercise) {
  const key = drawingKeyOf(exercise);
  return key && `${import.meta.env.BASE_URL}exercise-images/${key}.webp`;
}

// The player's big picture (Duet loop 4): the same drawing at 512px, public/exercise-images-512/,
// then the 168px file, in the order an <img> should try them. A file this build lacks falls through
// to the next (ExerciseThumb's onError), and the last failure draws the dumbbell.
export function exerciseImageSources(exercise, { large = false } = {}) {
  const key = drawingKeyOf(exercise);
  if (!key) return [];
  const small = `${import.meta.env.BASE_URL}exercise-images/${key}.webp`;
  return large ? [`${import.meta.env.BASE_URL}exercise-images-512/${key}.webp`, small] : [small];
}

// The simple icon chosen for this exercise, or null when its picture is a drawing (or nothing).
export function exerciseIconOf(exercise) {
  return exerciseIcon(exercise?.imageKey);
}

// Whether there is a real picture to show: a drawing or an equipment icon. Initials don't count, so a
// short strip that prefers pictures (RoutineDrawings, Explore) treats them as it always has.
export function hasExercisePicture(exercise) {
  const icon = exerciseIconOf(exercise);
  return icon ? icon.key !== INITIALS_ICON : exerciseImageSrc(exercise) !== null;
}

// The library drawing's key, or null when its picture is an icon (or nothing).
export function drawingKeyOf(exercise) {
  const key = exercise?.imageKey;
  if (typeof key !== 'string' || key.length > 100 || !IMAGE_KEY.test(key) || exerciseIcon(key)) return null;
  return key;
}
