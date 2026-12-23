// The simple icons an exercise of your own can wear when no library drawing fits it: a piece of
// equipment, or its own initials. The choice is saved in the same `imageKey` a drawing uses, but an
// icon has no file: ExerciseIconArt draws it, so it shows in every connectivity mode.
//
// The server accepts exactly these keys (ExercisePictures.java); both lists are checked against
// shared/exercise-pictures/icons.json. An installed app from before a key existed looks for its file,
// finds none and shows the dumbbell (ExerciseThumb's onError).
export const INITIALS_ICON = 'icon-initials';

export const EXERCISE_ICONS = [
  { key: INITIALS_ICON, name: 'Initials' },
  { key: 'icon-dumbbell', name: 'Dumbbell' },
  { key: 'icon-barbell', name: 'Barbell' },
  { key: 'icon-kettlebell', name: 'Kettlebell' },
  { key: 'icon-machine', name: 'Machine' },
  { key: 'icon-bodyweight', name: 'Body' },
  { key: 'icon-cardio', name: 'Cardio' },
  { key: 'icon-timer', name: 'Timer' },
];

const BY_KEY = new Map(EXERCISE_ICONS.map((icon) => [icon.key, icon]));

export function exerciseIcon(key) {
  return BY_KEY.get(key) ?? null;
}
