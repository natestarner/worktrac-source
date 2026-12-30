import { resolveExerciseId } from '../../lib/exerciseIdMap';
import { isWorkingSet } from '../../utils/formulas';
import { suggestedType } from '../../utils/workoutType';
import { appendExercises, draftFromRoutine, setRowSetCount } from './routineDraft';

// "Save as a routine" (Nate, 2026-12-27): a workout already done, as the draft of a new routine. Pure.
//
// Each exercise once, in the order it was first logged, with how many sets were done. NOT the weights and reps as
// targets: a target stays put, so Log would go on opening at today's numbers after the person had passed them, where
// a step without one fills in last time's. The timed player fills in nothing, so the weights come along beside the
// rows (`workoutWeights`) and become the person's targets if Timed goes on (routineDraft.js#setDraftTimed). Never the
// reps: those are what somebody manages, asked after each time through. Warm-ups aren't counted; an exercise with
// only warm-ups still comes.
//
// `entries` are a workout's own ([{ exerciseId, exerciseName, sets }]), History's or the live one's. One that is no
// longer in the library (`exerciseOf` has no row for it) can't be in a routine: `leftOut` has its name.
export function draftFromWorkout(entries, { exerciseOf, routines = [] }) {
  const sets = new Map(); // exercise id -> its working sets
  const leftOut = [];
  for (const entry of entries) {
    const id = resolveExerciseId(entry.exerciseId);
    if (exerciseOf(id)) sets.set(id, [...(sets.get(id) ?? []), ...entry.sets.filter(isWorkingSet)]);
    else leftOut.push(entry.exerciseName);
  }
  let draft = appendExercises(draftFromRoutine(null), [...sets.keys()], exerciseOf);
  for (const row of draft.rows) {
    const done = sets.get(row.exerciseId);
    if (done.length > 0) draft = setRowSetCount(draft, row.key, done.length);
  }
  draft = { ...draft, rows: draft.rows.map((row) => ({ ...row, workoutWeights: weightsOf(sets.get(row.exerciseId)) })) };
  return { draft: { ...draft, name: freeName(suggestedType(draft, exerciseOf), routines) }, leftOut };
}

// The weight of each set, as the builder's targets have them. A step's targets share one unit, so a set logged in
// another one is passed over, like a set with no weight.
function weightsOf(sets) {
  const weighed = sets.filter((s) => Number(s.weight) > 0);
  return weighed
    .filter((s) => s.unit === weighed[0].unit)
    .map((s) => ({ targetWeight: Number(s.weight), targetReps: null, targetUnit: s.unit ?? 'lb' }));
}

// The kind of workout it was ("Upper push"), or "Upper push 2" where there is one already. Nothing when the
// exercises don't say: the name box asks for one.
function freeName(type, routines) {
  if (!type) return '';
  const taken = new Set(routines.map((r) => r.name.trim().toLowerCase()));
  let name = type;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${type} ${n}`;
  return name;
}

// What to say about the exercises left out of it.
export function leftOutText(names) {
  return `${names.join(' and ')} ${names.length === 1 ? "isn't" : "aren't"} in your library any more, so not in this routine.`;
}

// Whether any of a workout was done in a routine: by History's word, or by a set's own while it is queued.
export function usedRoutine(entries) {
  return entries.some((entry) => entry.routineName || entry.sets.some((set) => set.routineRun?.key));
}
