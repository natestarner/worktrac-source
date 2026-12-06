import { arrayMove } from '@dnd-kit/sortable';

// The routine builder's draft: everything on the page, kept per person in AppStateContext
// (PERSON_DEFAULTS.routineDraft), which is written to localStorage synchronously. That is what keeps
// it through the trip to the add screen, a reload, an app switch, and swUpdate.js's silent reload
// after a deploy, which can happen on ANY route change -- including that trip (Nate, Dec 3).
//
// Pure functions over a plain object, so the reducer stays pure and every rule here is a unit test.
//
// {
//   routineId: null (a new routine) | number (the routine being edited),
//   name: string,
//   rows: [{ key, stepId, exerciseId, targetWeight, targetReps, targetUnit }],
//   nextKey: number,          // keys are never reused, and must survive a reload
//   base: { name, steps },    // what was loaded, to tell whether anything changed
// }
//
// Rows are OCCURRENCES, not exercise ids: a routine may list an exercise twice (bench, row, bench),
// so every operation addresses one position by its key (log-screen.md, "Routine stepping is
// index-based"). The targets ride along unread and go back on save: the request is the whole truth
// about the routine, so dropping them would wipe a trainer's numbers on every rename
// (api/routines.js).
//
// `stepId` (phase 1d) is the server's id for a loaded step, null for one added here. It goes back
// on save so the server keeps each step's identity across a reorder -- the sets logged at a step
// and the routine's report hang off it. A draft persisted before step ids has none, and the server
// then matches rows by exercise, in order (RoutineService#keepSteps).

function stepsOf(rows) {
  return rows.map((r) => [r.exerciseId, r.targetWeight ?? null, r.targetReps ?? null, r.targetUnit ?? null]);
}

export function draftFromRoutine(routine) {
  const rows = (routine?.exercises ?? []).map((e, i) => ({
    key: i + 1,
    stepId: e.id ?? null,
    exerciseId: e.exerciseId,
    targetWeight: e.targetWeight ?? null,
    targetReps: e.targetReps ?? null,
    targetUnit: e.targetUnit ?? null,
  }));
  const name = routine?.name ?? '';
  return {
    routineId: routine?.id ?? null,
    name,
    rows,
    nextKey: rows.length + 1,
    base: { name, steps: stepsOf(rows) },
  };
}

// Whether leaving would lose anything. A new routine with nothing typed has nothing to lose.
export function isDraftDirty(draft) {
  if (!draft) return false;
  if (draft.name !== draft.base?.name) return true;
  return JSON.stringify(stepsOf(draft.rows)) !== JSON.stringify(draft.base?.steps ?? []);
}

export function setDraftName(draft, name) {
  return { ...draft, name };
}

// Appended in the order given -- the order they were ticked ("Add 4", Nate, Dec 3).
export function appendExercises(draft, exerciseIds) {
  let nextKey = draft.nextKey;
  const added = exerciseIds.map((exerciseId) => ({
    key: nextKey++,
    stepId: null,
    exerciseId,
    targetWeight: null,
    targetReps: null,
    targetUnit: null,
  }));
  return { ...draft, rows: [...draft.rows, ...added], nextKey };
}

export function removeRow(draft, key) {
  return { ...draft, rows: draft.rows.filter((r) => r.key !== key) };
}

// One position at a time (the grip's arrow keys), or from one index to another (a drag's drop).
export function moveRow(draft, fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= draft.rows.length || fromIndex === toIndex) return draft;
  return { ...draft, rows: arrayMove(draft.rows, fromIndex, toIndex) };
}

// The create/update request. Duplicates are kept in order: the server stores one row per position.
export function routineRequest(draft, defaultUnit) {
  return {
    name: draft.name.trim(),
    exercises: draft.rows.map((row) => ({
      ...(row.stepId != null ? { id: row.stepId } : {}),
      exerciseId: row.exerciseId,
      targetWeight: row.targetWeight ?? null,
      targetReps: row.targetReps ?? null,
      // ⚠️ A weight with no unit is uninterpretable, and the database refuses the pairing
      // (CK_routine_exercises_target_unit). A loaded row keeps the unit it was WRITTEN in.
      targetUnit: row.targetWeight == null ? null : (row.targetUnit ?? defaultUnit ?? 'lb'),
    })),
  };
}

// A persisted draft from another build, or hand-edited storage: anything not shaped like a draft
// is no draft at all, never a crash during render (axis D in resilience.md).
export function isUsableDraft(draft) {
  return (
    !!draft &&
    typeof draft === 'object' &&
    typeof draft.name === 'string' &&
    Array.isArray(draft.rows) &&
    draft.rows.every((r) => r && r.key != null && r.exerciseId != null) &&
    Number.isFinite(draft.nextKey)
  );
}
