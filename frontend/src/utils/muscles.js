import { closestExercises } from './exerciseMatch';

// The muscle vocabulary "muscles worked" is described with -- the client's copy of the `muscles`
// table (backend V90/V91). The server sends only codes (`exercise.primaryMuscles`,
// `exercise.secondaryMuscles`); everything a person reads comes from here.
//
// Both this list and the server's table must equal shared/muscles/muscles.json (muscles.test.js and
// LibraryExerciseMusclesTest), so a muscle added on one side only cannot ship. Not imported from there:
// nothing in the production bundle reaches outside frontend/.
//
//   drawn   -- has a shape on the body diagram
//   counted -- counts toward muscle-volume statistics. 'full_body' and 'cardio' are labels for
//              conditioning work, not muscles, so they count toward nothing.
export const MUSCLES = [
  { code: 'neck', name: 'Neck', drawn: true, counted: true },
  { code: 'traps', name: 'Traps', drawn: true, counted: true },
  { code: 'shoulders', name: 'Shoulders', drawn: true, counted: true },
  { code: 'rear_delts', name: 'Rear delts', drawn: true, counted: true },
  { code: 'chest', name: 'Chest', drawn: true, counted: true },
  { code: 'biceps', name: 'Biceps', drawn: true, counted: true },
  { code: 'triceps', name: 'Triceps', drawn: true, counted: true },
  { code: 'forearms', name: 'Forearms', drawn: true, counted: true },
  { code: 'upper_back', name: 'Upper back', drawn: true, counted: true },
  { code: 'lats', name: 'Lats', drawn: true, counted: true },
  { code: 'lower_back', name: 'Lower back', drawn: true, counted: true },
  { code: 'abs', name: 'Abs', drawn: true, counted: true },
  { code: 'obliques', name: 'Obliques', drawn: true, counted: true },
  { code: 'hip_flexors', name: 'Hip flexors', drawn: true, counted: true },
  { code: 'glutes', name: 'Glutes', drawn: true, counted: true },
  { code: 'abductors', name: 'Abductors', drawn: true, counted: true },
  { code: 'adductors', name: 'Adductors', drawn: true, counted: true },
  { code: 'quads', name: 'Quads', drawn: true, counted: true },
  { code: 'hamstrings', name: 'Hamstrings', drawn: true, counted: true },
  { code: 'calves', name: 'Calves', drawn: true, counted: true },
  { code: 'full_body', name: 'Full body', drawn: false, counted: false },
  { code: 'cardio', name: 'Cardio', drawn: false, counted: false },
];

// How MusclePicker groups the vocabulary, so it shows a handful of rows instead of 22 chips. Every
// muscle is in exactly one group (muscles.test.js), so one added above without a group fails the
// build rather than silently going missing from the picker. Client-only: the server has no groups.
export const MUSCLE_GROUPS = [
  { name: 'Shoulders and back', codes: ['neck', 'traps', 'shoulders', 'rear_delts', 'upper_back', 'lats', 'lower_back'] },
  { name: 'Chest and arms', codes: ['chest', 'biceps', 'triceps', 'forearms'] },
  { name: 'Core', codes: ['abs', 'obliques', 'hip_flexors'] },
  { name: 'Legs', codes: ['glutes', 'quads', 'hamstrings', 'abductors', 'adductors', 'calves'] },
  { name: 'Conditioning', codes: ['full_body', 'cardio'] },
];

const BY_CODE = new Map(MUSCLES.map((m) => [m.code, m]));

export function muscleByCode(code) {
  return BY_CODE.get(code);
}

// Display name for a code. A code this build does not know (a muscle added to the server after
// this App Store build shipped) is shown as nothing rather than as its raw code.
export function muscleName(code) {
  return BY_CODE.get(code)?.name;
}

// A starting guess at a new custom exercise's muscles: those of the library exercise its name is
// closest to (utils/exerciseMatch.js), the same one whose picture is suggested. Returned as the
// picker's prefill, never saved on its own; null when nothing is close. Reads the cached catalog, so
// it works offline exactly as online.
export function suggestMuscles(name, catalog) {
  const described = (catalog || []).filter((row) => exerciseMuscles(row).primary.length > 0);
  const [closest] = closestExercises(name, described, { limit: 1 });
  return closest ? { from: closest.name, ...exerciseMuscles(closest) } : null;
}

// An exercise's muscles, tolerant of every shape a client can hold: a catalog row cached before the
// fields existed (absent), a temp row created offline (absent), and codes this build does not know
// (dropped). Always returns arrays, so callers never branch on "has muscles data".
export function exerciseMuscles(exercise) {
  const known = (codes) => (Array.isArray(codes) ? codes.filter((c) => BY_CODE.has(c)) : []);
  return {
    primary: known(exercise?.primaryMuscles),
    secondary: known(exercise?.secondaryMuscles),
  };
}

// What else works an exercise's muscles, for "Same muscles" where one is swapped for another: the most of
// its main muscles first, then the ones tracked the same way (reps for reps), then A to Z. Never the
// exercise itself. Empty for one with no muscles listed.
export function sameMuscles(exercise, candidates) {
  const main = exerciseMuscles(exercise).primary;
  if (main.length === 0) return [];
  return candidates
    .filter((ex) => ex.id !== exercise.id)
    .map((ex) => {
      const theirs = exerciseMuscles(ex).primary;
      const shared = main.filter((code) => theirs.includes(code)).length;
      return { ex, shared, extra: theirs.length - shared, kind: ex.trackingType === exercise.trackingType ? 0 : 1 };
    })
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared || a.kind - b.kind || a.extra - b.extra || a.ex.name.localeCompare(b.ex.name))
    .map(({ ex }) => ex);
}
