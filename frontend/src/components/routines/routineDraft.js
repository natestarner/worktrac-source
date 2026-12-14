import { formatRestTime } from '../../utils/datetime';
import { arrayMove } from '@dnd-kit/sortable';
import {
  MAIN,
  ROUNDS_MAX,
  SECTIONS,
  ROUTINE_STANDARD,
  ROUTINE_TIMED,
  isTimedRoutine,
  roundsOf,
  sectionOf,
  sectionRank,
  withStepDefaults,
} from '../../utils/timedSteps';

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
//   timed: boolean,           // the Timed switch (phase 3): its steps' settings and targets show
//   editable: boolean,        // may this login change the routine itself (RoutineDto.editable)
//   managedByName: string|null, // who manages a family routine, for the locked page's line
//   rows: [{ key, stepId, exerciseId, targetWeight, targetReps, targetUnit, inheritedReps,
//            stepMode, durationSeconds, restAfterSeconds, note }],
//   nextKey: number,          // keys are never reused, and must survive a reload
//   base: { name, family, timed, steps }, // what was loaded, to tell whether anything changed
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
//
// Phase 3, timed routines. Each row also carries the step's SHARED settings (stepMode,
// durationSeconds, restAfterSeconds, note: utils/timedSteps.js), which the server stores on the step
// and everyone doing it sees. Like the targets they ride along on every save, Timed on or off:
// turning Timed off HIDES them, it never drops them, so turning it back on loses nothing. A row with
// no mode yet (added while Timed was off, or saved by an older build) gets its defaults the moment
// the routine is timed: when the switch goes on, when a step is added to a timed routine, and on
// the way out (routineRequest), so what the page shows is what is saved. A draft persisted before
// phase 3 has none of these: an ordinary routine with no settings, which is what it was.

// Rounds and sections (V147, the routine builder hand-off). The draft also holds `rounds`,
// `roundRestSeconds` and `roundRestUntilReady`, and each row its `section` (warmup | main | cooldown).
// Rows are kept in section order (warm-up, main, cool-down) after every change, so the page draws
// each section as one run of rows and the request is already in the order the server keeps. A draft
// persisted before sections has none of these: one round, every row main.

// Whether a routine's page shows everyone's own targets: only on a TIMED routine (Nate, Dec 6). On
// a plain routine the fields were one more thing per step to look past. `routine` is a RoutineDto or
// a draft. Only the fields are hidden: the targets still load, ride along and go back on save, and
// their own write (saveRoutineTargets, PUT .../targets) is the same either way.
export function showsTargets(routine) {
  return isTimedRoutine(routine);
}

function settingsOf(r) {
  return [r.stepMode ?? null, r.durationSeconds ?? null, r.restAfterSeconds ?? null, r.note ?? null, sectionOf(r)];
}

function roundsPartOf(d) {
  return [roundsOf(d), d?.roundRestSeconds > 0 ? d.roundRestSeconds : null, d?.roundRestUntilReady === true];
}

// Stable: each section keeps its own order.
function inSectionOrder(rows) {
  return rows
    .map((r, i) => [r, i])
    .sort((a, b) => sectionRank(sectionOf(a[0])) - sectionRank(sectionOf(b[0])) || a[1] - b[1])
    .map(([r]) => r);
}

function stepsOf(rows) {
  return rows.map((r) => [r.exerciseId, r.targetWeight ?? null, r.targetReps ?? null, r.targetUnit ?? null, ...settingsOf(r)]);
}

export function draftFromRoutine(routine) {
  const loaded = (routine?.exercises ?? []).map((e, i) => {
    const own = e.ownTarget !== false;
    return {
      key: i + 1,
      stepId: e.id ?? null,
      exerciseId: e.exerciseId,
      targetWeight: own ? (e.targetWeight ?? null) : null,
      targetReps: own ? (e.targetReps ?? null) : null,
      targetUnit: own ? (e.targetUnit ?? null) : null,
      inheritedReps: own ? null : (e.targetReps ?? null),
      stepMode: e.stepMode ?? null,
      durationSeconds: e.durationSeconds ?? null,
      restAfterSeconds: e.restAfterSeconds ?? null,
      note: e.note ?? null,
      section: sectionOf(e),
    };
  });
  const rows = inSectionOrder(loaded);
  const name = routine?.name ?? '';
  const rounds = roundsOf(routine);
  const roundRestSeconds = routine?.roundRestSeconds > 0 ? routine.roundRestSeconds : null;
  const roundRestUntilReady = routine?.roundRestUntilReady === true;
  const family = routine?.family === true;
  const timed = isTimedRoutine(routine);
  return {
    routineId: routine?.id ?? null,
    name,
    family,
    timed,
    // Absent (a routine cached before 2a) is "yes": the server still refuses, with its own message.
    editable: routine?.editable !== false,
    managedByName: routine?.managedByName ?? null,
    rounds,
    roundRestSeconds,
    roundRestUntilReady,
    rows,
    nextKey: rows.length + 1,
    base: { name, family, timed, rounds, roundRestSeconds, roundRestUntilReady, steps: stepsOf(rows) },
  };
}

// Whether leaving would lose anything. A new routine with nothing typed has nothing to lose.
export function isDraftDirty(draft) {
  if (!draft) return false;
  if (draft.name !== draft.base?.name) return true;
  if (!!draft.family !== !!draft.base?.family) return true;
  if (!!draft.timed !== !!draft.base?.timed) return true;
  if (JSON.stringify(roundsPartOf(draft)) !== JSON.stringify(roundsPartOf(draft.base))) return true;
  return JSON.stringify(stepsOf(draft.rows)) !== JSON.stringify(draft.base?.steps ?? []);
}

export function setDraftName(draft, name) {
  return { ...draft, name };
}

export function setDraftFamily(draft, family) {
  return { ...draft, family: !!family };
}

// The Timed switch. On, every step with no settings yet takes its defaults (`exerciseOf(exerciseId)`
// is the catalog lookup); off, nothing is touched, only hidden.
export function setDraftTimed(draft, timed, exerciseOf) {
  if (!timed) return { ...draft, timed: false };
  return { ...draft, timed: true, rows: draft.rows.map((r) => withStepDefaults(r, exerciseOf?.(r.exerciseId))) };
}

// The Rounds stepper (1 to ROUNDS_MAX). Going back to 1 keeps the rest between rounds, hidden.
export function setDraftRounds(draft, rounds) {
  return { ...draft, rounds: Math.max(1, Math.min(ROUNDS_MAX, Math.floor(rounds) || 1)) };
}

// The rest between rounds: a time (picking one turns Until ready off), or Until ready.
export function setDraftRoundRest(draft, { seconds, untilReady }) {
  return {
    ...draft,
    roundRestSeconds: seconds === undefined ? (draft.roundRestSeconds ?? null) : seconds > 0 ? seconds : null,
    roundRestUntilReady: untilReady === undefined ? draft.roundRestUntilReady === true : !!untilReady,
  };
}

// "Use for all steps": this step's rest after, copied to every step in its section.
export function copyRestToSection(draft, key) {
  const source = draft.rows.find((r) => r.key === key);
  if (!source) return draft;
  const section = sectionOf(source);
  const rest = source.restAfterSeconds > 0 ? source.restAfterSeconds : null;
  return { ...draft, rows: draft.rows.map((r) => (sectionOf(r) === section ? { ...r, restAfterSeconds: rest } : r)) };
}

// What "Use for all steps" did, said under it in the step's sheet (Duet, Dec 11: nothing on the page
// moves when every row already shows that rest). Counted as the rest runs: a section's last step
// rests on nothing. Null when there is nothing to say (a one-step section, an unknown key).
export function copyRestSummary(draft, key) {
  const source = draft.rows.find((r) => r.key === key);
  if (!source) return null;
  const resting = draft.rows.filter((r) => sectionOf(r) === sectionOf(source)).length - 1;
  if (resting < 1) return null;
  const steps = resting === 1 ? '1 step' : `${resting} steps`;
  return source.restAfterSeconds > 0 ? `Rest ${formatRestTime(source.restAfterSeconds)} set on ${steps}.` : `Rest removed from ${steps}.`;
}

// One step's shared settings: any of stepMode, durationSeconds, restAfterSeconds, note.
export function setRowSettings(draft, key, patch) {
  return { ...draft, rows: draft.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) };
}

// Duplicate (Nate, Dec 3: one set per step, so doing an exercise twice is two steps): an exact copy
// of the step right below it, settings and targets included, as a NEW step (no stepId).
export function duplicateRow(draft, key) {
  const index = draft.rows.findIndex((r) => r.key === key);
  if (index === -1) return draft;
  const copy = { ...draft.rows[index], key: draft.nextKey, stepId: null };
  const rows = [...draft.rows.slice(0, index + 1), copy, ...draft.rows.slice(index + 1)];
  return { ...draft, rows, nextKey: draft.nextKey + 1 };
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

// Appended in the order given -- the order they were ticked ("Add 4", Nate, Dec 3) -- at the end of
// their section (the add screen's Warm-up / Workout / Cool-down; Workout when none is given). On a
// timed routine each takes its defaults.
export function appendExercises(draft, exerciseIds, exerciseOf, section = MAIN) {
  let nextKey = draft.nextKey;
  const added = exerciseIds.map((exerciseId) => {
    const row = {
      key: nextKey++,
      stepId: null,
      exerciseId,
      targetWeight: null,
      targetReps: null,
      targetUnit: null,
      stepMode: null,
      durationSeconds: null,
      restAfterSeconds: null,
      note: null,
      section: sectionOf({ section }),
    };
    return draft.timed ? withStepDefaults(row, exerciseOf?.(exerciseId)) : row;
  });
  return { ...draft, rows: inSectionOrder([...draft.rows, ...added]), nextKey };
}

export function removeRow(draft, key) {
  return { ...draft, rows: draft.rows.filter((r) => r.key !== key) };
}

// Undo after a remove: the row back where it was.
export function restoreRow(draft, row, index) {
  if (draft.rows.some((r) => r.key === row.key)) return draft;
  const rows = [...draft.rows];
  rows.splice(Math.max(0, Math.min(index, rows.length)), 0, row);
  return { ...draft, rows: inSectionOrder(rows) };
}

// A drag's drop, from one index to another. The step joins the section of the step it was dropped
// on, so dragging a step past a heading moves it into that section (the hand-off: no section control
// in the step editor).
export function moveRow(draft, fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= draft.rows.length || fromIndex === toIndex) return draft;
  const section = sectionOf(draft.rows[toIndex]);
  const moved = arrayMove(draft.rows, fromIndex, toIndex).map((r, i) => (i === toIndex ? { ...r, section } : r));
  return { ...draft, rows: inSectionOrder(moved) };
}

// The grip's arrow keys: one position up or down. At a section's edge the step first crosses the
// heading into the next section (it becomes that section's first or last step), the keyboard's way
// of moving between sections.
//
// With `sections` (the builder shows its headings), a step at the edge of its section goes to the NEXT
// section in that direction, empty or not: an empty section has no heading on screen, so there is no
// neighbour to cross to, and a step moved out of the Warm-up could never be moved back (Duet, Dec 13).
// Rows stay in section order, so changing the section alone puts it at the boundary.
export function moveRowByOne(draft, index, dir, { sections = false } = {}) {
  const row = draft.rows[index];
  if (!row) return draft;
  const neighbour = draft.rows[index + dir];
  if (neighbour && sectionOf(neighbour) === sectionOf(row)) {
    return { ...draft, rows: arrayMove(draft.rows, index, index + dir) };
  }
  const section = sections ? SECTIONS[sectionRank(sectionOf(row)) + dir] : neighbour && sectionOf(neighbour);
  if (!section) return draft;
  return { ...draft, rows: draft.rows.map((r, i) => (i === index ? { ...r, section } : r)) };
}

// The create/update request. Duplicates are kept in order: the server stores one row per position.
// `routineType` is always sent: it is what tells the server this build sends the steps' settings,
// which are then the whole truth like the targets (RoutineRequest#sendsStepSettings).
export function routineRequest(draft, defaultUnit, exerciseOf) {
  return {
    name: draft.name.trim(),
    family: !!draft.family,
    routineType: draft.timed ? ROUTINE_TIMED : ROUTINE_STANDARD,
    rounds: roundsOf(draft),
    roundRestSeconds: draft.roundRestSeconds > 0 ? draft.roundRestSeconds : 0,
    roundRestUntilReady: draft.roundRestUntilReady === true,
    exercises: inSectionOrder(draft.rows).map((r) => {
      const row = draft.timed ? withStepDefaults(r, exerciseOf?.(r.exerciseId)) : r;
      return {
        ...(row.stepId != null ? { id: row.stepId } : {}),
        exerciseId: row.exerciseId,
        targetWeight: row.targetWeight ?? null,
        targetReps: row.targetReps ?? null,
        // ⚠️ A weight with no unit is uninterpretable, and the database refuses the pairing
        // (CK_routine_exercises_target_unit). A loaded row keeps the unit it was WRITTEN in.
        targetUnit: row.targetWeight == null ? null : (row.targetUnit ?? defaultUnit ?? 'lb'),
        stepMode: row.stepMode ?? null,
        durationSeconds: row.durationSeconds ?? null,
        restAfterSeconds: row.restAfterSeconds ?? null,
        note: row.note?.trim() ? row.note.trim() : null,
        section: sectionOf(row),
      };
    }),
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
