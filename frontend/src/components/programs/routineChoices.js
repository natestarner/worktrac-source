// What a program can be given, in the two groups its lists show (RoutinePickList.jsx): what it has already, each once
// and in the order it comes up, then the person's own routines that it doesn't have. A program always has its own copy
// of every routine (Nate, 2026-12-30), so one of the person's own that it has a copy of is only in the first.
//
// `inProgram`: the routine ids its workouts name. `routineById`: what each of those is in the program, which can be
// changed there and not saved yet (programDraft.js#changedRoutines).
export function routineChoices({ inProgram, routineById, routines, except = null }) {
  const own = [...new Set(inProgram)].map((id) => routineById.get(id)).filter(Boolean);
  const had = new Set(own.flatMap((r) => [r.id, r.listedRoutineId]));
  return {
    own: own.filter((r) => r.id !== except),
    yours: routines.filter((r) => !had.has(r.id)),
  };
}
