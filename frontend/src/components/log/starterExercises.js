import { allSearchableExercises } from '../../utils/exerciseSearch';

// The exercises a brand-new person's Log tab offers under "Start with one of these". A fixed list,
// in a fixed order of how much kit each needs: three bodyweight movements anyone can do at home
// (a push, a squat, a hold), then a dumbbell pull and one barbell press, so a gym user sees the
// library covers loaded lifts too. Not Pull-up: it needs a bar, and most beginners and children
// can't do one yet. Not a ranking and not "today's workout" -- the same five for everyone, less any
// this person already has, until they have five exercises of their own (startersFor).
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

// The six an empty PRs page asks "Where will you start?" with (prs/WhereToStart.jsx), three to a row: the same five,
// and a squat with a bar beside the press.
export const FIRST_PR_NAMES = ['Push-up', 'Air Squat', 'Dumbbell Row', 'Barbell Bench Press', 'Plank', 'Barbell Back Squat'];

export function starterExercises(catalog, names = STARTER_EXERCISE_NAMES) {
  if (!Array.isArray(catalog) || catalog.length === 0) return [];
  const byName = new Map();
  for (const ex of allSearchableExercises(catalog)) {
    if (!ex?.name || byName.has(ex.name.toLowerCase())) continue;
    byName.set(ex.name.toLowerCase(), ex);
  }
  return names.map((name) => byName.get(name.toLowerCase())).filter(Boolean);
}

// The Log page's ideas for one person. They used to vanish with the first exercise logged, which left a
// page with one chip on it (Nate, 2026-12-26: keep them until five). The person's list counts whatever
// put an exercise there, logged or starred: someone with five of their own needs no ideas.
export const STARTERS_UNTIL = 5;

export function startersFor(personExercises, catalog) {
  if (personExercises.length >= STARTERS_UNTIL) return [];
  const theirs = new Set(personExercises.map((e) => e.name.toLowerCase()));
  return starterExercises(catalog).filter((e) => !theirs.has(e.name.toLowerCase()));
}
