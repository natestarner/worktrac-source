import { allSearchableExercises } from '../../utils/exerciseSearch';

// The exercises a brand-new person's Log tab offers under "Or start with". A fixed list, in a
// fixed order: recognizable movements, bodyweight first, one barbell press so a gym user
// sees the library covers loaded lifts. Not a ranking and not "today's workout" -- the same
// five for everyone, and they leave the moment this person has favorited or logged anything.
//
// Names are the library's own. Which row wins is search's own list (allSearchableExercises):
// a household exercise of the same name hides the library row, so "Push-up" here and "Push-up"
// in search are the same exercise. A name the cached catalog doesn't have yet is skipped
// rather than leaving a blank row -- an older cache, or the library failing to load, falls
// through to the picker's existing empty copy.

export const STARTER_EXERCISE_NAMES = ['Push-up', 'Pull-up', 'Air Squat', 'Plank', 'Barbell Bench Press'];

export function starterExercises(catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) return [];
  const byName = new Map();
  for (const ex of allSearchableExercises(catalog)) {
    if (!ex?.name || byName.has(ex.name.toLowerCase())) continue;
    byName.set(ex.name.toLowerCase(), ex);
  }
  return STARTER_EXERCISE_NAMES.map((name) => byName.get(name.toLowerCase())).filter(Boolean);
}
