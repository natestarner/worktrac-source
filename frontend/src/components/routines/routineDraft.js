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
//   family: boolean,          // the Family switch (phase 2a): shared with the household
//   editable: boolean,        // may this login change the routine itself (RoutineDto.editable)
//   managedByName: string|null, // who manages a family routine, for the locked page's line
//   rows: [{ key, stepId, exerciseId, timed, targetWeight, targetReps, targetUnit, inheritedReps }],
//   nextKey: number,          // keys are never reused, and must survive a reload
//   base: { name, family, steps }, // what was loaded, to tell whether anything changed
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
//
// Targets are the active person's OWN (phase 2a, "Your targets": routine_step_targets), never the
// routine's: saving writes them as that person's alone. On a family routine somebody hasn't set
// targets on, the server sends the creator's reps with `ownTarget: false` (never the weight); those
// are kept as `inheritedReps`, shown as a hint and never saved as the person's own. A step from a
// build before 2a has no `ownTarget` and reads as the person's own, as it always did.
//
// A draft persisted before 2a has no family/editable/managedByName: it reads as an ordinary routine
// this login may change, which is what every routine was then.

// Whether a routine's page shows everyone's own targets: only on a TIMED routine (Nate, Dec 6). On
// a plain routine the fields were one more thing per step to look past. `steps` are a draft's rows
// or a RoutineDto's exercises; a step is timed once Phase 3 gives it a timer (`timed`), so until
// then no routine shows them. Only the fields are hidden: the targets still load, ride along and go
// back on save, and their own write (saveRoutineTargets, PUT .../targets) is unchanged, ready for
// the routines that show them.
export function showsTargets(steps) {
  return (steps ?? []).some((step) => step?.timed === true);
}

function stepsOf(rows) {
  return rows.map((r) => [r.exerciseId, r.targetWeight ?? null, r.targetReps ?? null, r.targetUnit ?? null]);
}

export function draftFromRoutine(routine) {
  const rows = (routine?.exercises ?? []).map((e, i) => {
    const own = e.ownTarget !== false;
    return {
      key: i + 1,
      stepId: e.id ?? null,
      exerciseId: e.exerciseId,
      timed: e.timed === true,
      targetWeight: own ? (e.targetWeight ?? null) : null,
      targetReps: own ? (e.targetReps ?? null) : null,
      targetUnit: own ? (e.targetUnit ?? null) : null,
      inheritedReps: own ? null : (e.targetReps ?? null),
    };
  });
  const name = routine?.name ?? '';
  const family = routine?.family === true;
  return {
    routineId: routine?.id ?? null,
    name,
    family,
    // Absent (a routine cached before 2a) is "yes": the server still refuses, with its own message.
    editable: routine?.editable !== false,
    managedByName: routine?.managedByName ?? null,
    rows,
    nextKey: rows.length + 1,
    base: { name, family, steps: stepsOf(rows) },
  };
}

// Whether leaving would lose anything. A new routine with nothing typed has nothing to lose.
export function isDraftDirty(draft) {
  if (!draft) return false;
  if (draft.name !== draft.base?.name) return true;
  if (!!draft.family !== !!draft.base?.family) return true;
  return JSON.stringify(stepsOf(draft.rows)) !== JSON.stringify(draft.base?.steps ?? []);
}

export function setDraftName(draft, name) {
  return { ...draft, name };
}

export function setDraftFamily(draft, family) {
  return { ...draft, family: !!family };
}

// One step's own targets. A weight with no unit takes the one given (the account's default); a
// cleared weight clears its unit, the server's pairing rule (RoutineStepTarget#set).
export function setRowTarget(draft, key, { targetWeight, targetReps }, defaultUnit) {
  return {
    ...draft,
    rows: draft.rows.map((r) => {
      if (r.key !== key) return r;
      const weight = targetWeight === undefined ? r.targetWeight : targetWeight;
      const reps = targetReps === undefined ? r.targetReps : targetReps;
      return {
        ...r,
        targetWeight: weight,
        targetReps: reps,
        targetUnit: weight == null ? null : (r.targetUnit ?? defaultUnit ?? 'lb'),
      };
    }),
  };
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
    family: !!draft.family,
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

// A family routine somebody else manages saves only this person's targets
// (PUT .../routines/{id}/targets), one entry per step that has an id. A step with nothing set is
// sent empty-handed, which is what clears it.
export function targetsRequest(draft, defaultUnit) {
  return draft.rows
    .filter((row) => row.stepId != null)
    .map((row) => ({
      stepId: row.stepId,
      targetWeight: row.targetWeight ?? null,
      targetReps: row.targetReps ?? null,
      targetUnit: row.targetWeight == null ? null : (row.targetUnit ?? defaultUnit ?? 'lb'),
    }));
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
