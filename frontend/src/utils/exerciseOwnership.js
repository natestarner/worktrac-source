// Who may describe an exercise (its muscles, its measure, its picture): whoever added it, or the account
// owner. Rename's rule without its "nobody else is using it" part, since none of these relabel anybody's
// history. Never a library exercise. Fails OPEN on a row cached before `createdByYou` existed; the server
// is the authority (ExerciseService's mayEditSharedResource).
export function mayDescribeExercise(exercise, { isMember }) {
  return !!exercise && !exercise.isGlobal && (exercise.createdByYou !== false || !isMember);
}
