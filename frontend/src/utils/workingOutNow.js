// Somebody else's open exercise stops being "now" an hour after they were last on screen.
export const OPEN_EXERCISE_MS = 60 * 60 * 1000;

/**
 * The exercises other people on this phone have open: [{ exerciseId, personIds }], newest first, everybody on
 * the same exercise in one row.
 *
 * `people`: who may be named, by id. `open`: AppStateContext's openExercisesByPerson. `isWorkingOut(personId)`:
 * their workout is still going, and they are not in a timed routine (that one is joined from its own row).
 * `idOf`: an exercise made offline keeps its temporary id in a path until it is saved. `logged`: the exercises
 * the person on screen has already done in this workout.
 */
export function workingOutNow({ people, personId, open, isWorkingOut, idOf = (id) => id, logged = [], now }) {
  const done = new Set(logged.map(idOf));
  const rows = new Map();
  people
    .filter((id) => id !== personId && open[id] && now - open[id].leftScreenAt < OPEN_EXERCISE_MS && isWorkingOut(id))
    .sort((a, b) => open[b].leftScreenAt - open[a].leftScreenAt)
    .forEach((id) => {
      const exerciseId = idOf(open[id].exerciseId);
      if (done.has(exerciseId)) return;
      if (rows.has(exerciseId)) rows.get(exerciseId).personIds.push(id);
      else rows.set(exerciseId, { exerciseId, personIds: [id] });
    });
  return [...rows.values()];
}
