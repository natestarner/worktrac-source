import { allSearchableExercises } from '../../utils/exerciseSearch';

// The exercises a brand-new person's Log tab offers under "Start with one of these". A fixed list,
// in a fixed order of how much kit each needs: three bodyweight movements anyone can do at home
// (a push, a squat, a hold), then a dumbbell pull and one barbell press, so a gym user sees the
// library covers loaded lifts too. Not Pull-up: it needs a bar, and most beginners and children
// can't do one yet. Not a ranking and not "today's workout" -- the same five for everyone, and
// they leave the moment this person has favorited or logged anything.
//
// ⚠️ These are library NAMES, so renaming one in a migration drops it from this list without an
// error. log-starters.spec.ts asserts all five against the real seeded library for that reason.
//
// Names are the library's own. Which row wins is search's own list (allSearchableExercises):
// a household exercise of the same name hides the library row, so "Push-up" here and "Push-up"
// in search are the same exercise. A name the cached catalog doesn't have yet is skipped
// rather than leaving a blank row -- an older cache, or the library failing to load, falls
// through to the picker's existing empty copy.

export const STARTER_EXERCISE_NAMES = ['Push-up', 'Air Squat', 'Plank', 'Dumbbell Row', 'Barbell Bench Press'];

export function starterExercises(catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) return [];
  const byName = new Map();
  for (const ex of allSearchableExercises(catalog)) {
    if (!ex?.name || byName.has(ex.name.toLowerCase())) continue;
    byName.set(ex.name.toLowerCase(), ex);
  }
  return STARTER_EXERCISE_NAMES.map((name) => byName.get(name.toLowerCase())).filter(Boolean);
}
