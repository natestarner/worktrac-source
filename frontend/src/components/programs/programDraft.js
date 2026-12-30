// The program being made or edited (ProgramBuilder.jsx), and every change to it. Pure: each takes the draft and
// gives the next one, or the same object when nothing changes, so it can run inside the reducer.
//
//   { programId, name, note, timesAround, weeks: [{ key, name, note, rows: [{ key, id, routineId, name, targets,
//     planned }] }], nextKey, base }
//
// It is the person's DRAFT in AppStateContext (`programDraft`), kept on the device as the routine builder's is:
// saving is refused without a connection, and nothing built may be lost to that. A row keeps the `id` of the
// workout it came from wherever it moves to, so what people did in it stays theirs; a new one has none.
//
// `targets` are this person's own for that workout alone (utils/programNumbers.js), as ProgramDto sends them; empty
// for the routine's. Undefined goes back absent, which leaves what the server has: none of their own yet, or a list
// this device held before it knew of them. `planned` is the sets and reps somebody else planned there
// (utils/planTargets.js): shown under theirs, and sent only with a copy of the workout, which the server can't know
// is one. A week's `name` and `note` are '' for none, and undefined in the same way.

import { planBeneath } from '../../utils/planTargets';
import { carriedTarget } from '../../utils/stepAlternatives';

export const MAX_PROGRAM_WORKOUTS = 100;
export const MAX_PROGRAM_WEEKS = 52;
export const MAX_TIMES_AROUND = 10;

// From a program in the list, or null for a new one: a week with nothing in it yet.
export function draftFromProgram(program) {
  const rows = (program?.workouts ?? []).map((w, i) => ({
    week: w.week,
    key: i + 1,
    id: w.id,
    routineId: w.routineId,
    name: w.name,
    ...(w.targets ? { targets: w.targets } : {}),
    ...plannedIn(w),
  }));
  const words = (n) => {
    if (program && !program.weeks) return {};
    const week = program?.weeks.find((w) => w.week === n);
    return { name: week?.name ?? '', note: week?.note ?? '' };
  };
  const weekCount = Math.max(1, ...rows.map((r) => r.week));
  const weeks = [];
  for (let n = 1; n <= weekCount; n += 1) {
    weeks.push({ key: rows.length + n, ...words(n), rows: rows.filter((r) => r.week === n).map(({ week: _week, ...row }) => row) });
  }
  const draft = {
    programId: program?.id ?? null,
    name: program?.name ?? '',
    note: program?.note ?? '',
    timesAround: program?.timesAround ?? 1,
    weeks,
    nextKey: rows.length + weekCount + 1,
  };
  return { ...draft, base: contentOf(draft) };
}

// A workout's plan at the steps where it is somebody else's (utils/planTargets.js#planBeneath).
function plannedIn({ plan, targets }) {
  const own = new Map((targets ?? []).map((t) => [t.stepId, t]));
  const planned = (plan ?? []).filter((p) => planBeneath(own.get(p.stepId) ?? {}, p));
  return planned.length > 0 ? { planned } : {};
}

// Kept on the device, so it can come from an older or a newer build.
export function isUsableProgramDraft(draft) {
  return (
    !!draft &&
    typeof draft === 'object' &&
    typeof draft.name === 'string' &&
    typeof draft.note === 'string' &&
    Number.isFinite(draft.timesAround) &&
    Number.isFinite(draft.nextKey) &&
    Array.isArray(draft.weeks) &&
    draft.weeks.length > 0 &&
    draft.weeks.every((w) => w && w.key != null && Array.isArray(w.rows) && w.rows.every((r) => r && r.key != null && r.routineId != null))
  );
}

function contentOf({ name, note, timesAround, weeks }) {
  return JSON.stringify([name, note, timesAround, weeks.map((w) => [w.name?.trim() || null, w.note?.trim() || null, w.rows.map((r) => [r.id, r.routineId, r.targets ?? null])])]);
}

export function isProgramDraftDirty(draft) {
  return isUsableProgramDraft(draft) && draft.base !== contentOf(draft);
}

export function workoutCount(draft) {
  return draft.weeks.reduce((n, w) => n + w.rows.length, 0);
}

// Weeks somebody will do: one left empty isn't saved.
export function filledWeeks(draft) {
  return draft.weeks.filter((w) => w.rows.length > 0).length;
}

// What a save sends (ProgramRequest). Weeks are numbered as they stand on screen; the server closes up empty ones.
export function programRequest(draft) {
  return {
    name: draft.name.trim(),
    note: draft.note.trim() || null,
    timesAround: draft.timesAround,
    workouts: draft.weeks.flatMap((w, i) =>
      w.rows.map((r) => ({
        ...(r.id == null ? {} : { id: r.id }),
        week: i + 1,
        routineId: r.routineId,
        ...(r.targets ? { targets: r.targets } : {}),
        ...(r.id == null && r.planned ? { plan: r.planned } : {}),
      })),
    ),
    ...(draft.weeks.some((w) => w.name !== undefined) ? { weeks: weekWords(draft) } : {}),
  };
}

const weekWords = (draft) =>
  draft.weeks
    .map((w, i) => ({ week: i + 1, name: w.name?.trim() || null, note: w.note?.trim() || null, empty: w.rows.length === 0 }))
    .filter((w) => !w.empty && (w.name || w.note))
    .map(({ week, name, note }) => ({ week, name, note }));

export const setTimesAround = (draft, n) => ({ ...draft, timesAround: Math.min(MAX_TIMES_AROUND, Math.max(1, n)) });

const withWeeks = (draft, weeks) => ({ ...draft, weeks });

/** A week's name or note ({ name } or { note }). */
export const setWeekWords = (draft, weekKey, patch) =>
  withWeeks(draft, draft.weeks.map((w) => (w.key === weekKey ? { ...w, name: w.name ?? '', note: w.note ?? '', ...patch } : w)));

/** Whether a workout has numbers of its own that week, whoever's, at a step its routine still has. */
export function hasOwnTargets(row, routine) {
  const steps = routine?.exercises && new Set(routine.exercises.map((step) => step.id));
  return [...(row.targets ?? []), ...(row.planned ?? [])].some((t) => !steps || steps.has(t.stepId));
}

/**
 * An exercise put in another's place in a routine keeps each week's sets and reps, never its weight, as the server
 * has just done for what is saved (RoutineTargets#carryToReplacements). `replaced`: routineDraft.js#replacedSteps.
 * A draft with nothing else changed still has nothing to save.
 */
export function carryReplaced(draft, routineId, replaced) {
  const by = new Map(replaced.map((r) => [r.from, r]));
  const move = (list, carry) =>
    list?.flatMap((t) => {
      const r = by.get(t.stepId);
      return r ? carry(t, r) : [t];
    });
  const own = (t, r) => {
    const kept = carriedTarget(t, r.repsCarry);
    const empty = [kept, ...(kept.targetSets ?? [])].every((set) => set.targetReps == null) && kept.targetSetCount == null;
    return empty ? [] : [{ stepId: r.to, ...kept }];
  };
  const plan = (p, r) => (r.repsCarry ? [{ ...p, stepId: r.to }] : p.setCount == null ? [] : [{ stepId: r.to, setCount: p.setCount, sets: [] }]);
  const next = withWeeks(
    draft,
    draft.weeks.map((w) => ({
      ...w,
      rows: w.rows.map((r) => {
        if (r.routineId !== routineId || !(r.targets || r.planned)) return r;
        return { ...r, ...(r.targets ? { targets: move(r.targets, own) } : {}), ...(r.planned ? { planned: move(r.planned, plan) } : {}) };
      }),
    })),
  );
  return isProgramDraftDirty(draft) ? next : { ...next, base: contentOf(next) };
}

/** This person's own targets for one workout; empty for the routine's. */
export const setWorkoutTargets = (draft, key, targets) =>
  withWeeks(draft, draft.weeks.map((w) => ({ ...w, rows: w.rows.map((r) => (r.key === key ? { ...r, targets } : r)) })));

const inWeek = (draft, weekKey, change) => withWeeks(draft, draft.weeks.map((w) => (w.key === weekKey ? { ...w, rows: change(w.rows) } : w)));

// `routines`: [{ id, name }], in the order they were ticked. Stops at the limit.
export function addWorkouts(draft, weekKey, routines) {
  const fits = routines.slice(0, MAX_PROGRAM_WORKOUTS - workoutCount(draft));
  if (fits.length === 0 || !draft.weeks.some((w) => w.key === weekKey)) return draft;
  const added = fits.map((r, i) => ({ key: draft.nextKey + i, id: null, routineId: r.id, name: r.name }));
  return { ...inWeek(draft, weekKey, (rows) => [...rows, ...added]), nextKey: draft.nextKey + added.length };
}

export function addWeek(draft) {
  if (draft.weeks.length >= MAX_PROGRAM_WEEKS) return draft;
  return { ...withWeeks(draft, [...draft.weeks, { key: draft.nextKey, name: '', note: '', rows: [] }]), nextKey: draft.nextKey + 1 };
}

// A copy right after it, name, targets and all: new workouts, with nothing done in them.
export function duplicateWeek(draft, weekKey) {
  const at = draft.weeks.findIndex((w) => w.key === weekKey);
  if (at === -1 || !canDuplicate(draft, weekKey)) return draft;
  const { rows, ...words } = draft.weeks[at];
  const copy = { ...words, key: draft.nextKey, rows: rows.map((r, i) => ({ ...r, key: draft.nextKey + 1 + i, id: null })) };
  return { ...withWeeks(draft, insertAt(draft.weeks, at + 1, copy)), nextKey: draft.nextKey + 1 + rows.length };
}

export function canDuplicate(draft, weekKey) {
  const week = draft.weeks.find((w) => w.key === weekKey);
  return !!week && draft.weeks.length < MAX_PROGRAM_WEEKS && workoutCount(draft) + week.rows.length <= MAX_PROGRAM_WORKOUTS;
}

export function moveWeek(draft, weekKey, dir) {
  const from = draft.weeks.findIndex((w) => w.key === weekKey);
  const to = from + dir;
  if (from === -1 || to < 0 || to >= draft.weeks.length) return draft;
  const weeks = [...draft.weeks];
  [weeks[from], weeks[to]] = [weeks[to], weeks[from]];
  return withWeeks(draft, weeks);
}

// There is always a week to add to.
export function removeWeek(draft, weekKey) {
  if (draft.weeks.length < 2) return draft;
  return withWeeks(draft, draft.weeks.filter((w) => w.key !== weekKey));
}

export function removeWorkout(draft, key) {
  return withWeeks(draft, draft.weeks.map((w) => (w.rows.some((r) => r.key === key) ? { ...w, rows: w.rows.filter((r) => r.key !== key) } : w)));
}

// Where a row is: { week, row } as positions, or null.
export function placeOfRow(draft, key) {
  for (let week = 0; week < draft.weeks.length; week += 1) {
    const row = draft.weeks[week].rows.findIndex((r) => r.key === key);
    if (row !== -1) return { week, row };
  }
  return null;
}

export const rowOf = (draft, key) => draft.weeks.flatMap((w) => w.rows).find((r) => r.key === key) ?? null;

function placeRow(draft, key, week, at) {
  const row = rowOf(draft, key);
  return withWeeks(draft, removeWorkout(draft, key).weeks.map((w, i) => (i === week ? { ...w, rows: insertAt(w.rows, at, row) } : w)));
}

// Undoing a Remove: back where it was in `was`, or as near as the draft still has.
export function putBackWorkout(draft, was, key) {
  const from = placeOfRow(was, key);
  if (!from || rowOf(draft, key)) return draft;
  const same = draft.weeks.findIndex((w) => w.key === was.weeks[from.week].key);
  const week = same === -1 ? draft.weeks.length - 1 : same;
  return withWeeks(draft, draft.weeks.map((w, i) => (i === week ? { ...w, rows: insertAt(w.rows, from.row, was.weeks[from.week].rows[from.row]) } : w)));
}

export function putBackWeek(draft, was, weekKey) {
  const at = was.weeks.findIndex((w) => w.key === weekKey);
  if (at === -1 || draft.weeks.some((w) => w.key === weekKey)) return draft;
  return withWeeks(draft, insertAt(draft.weeks, at, was.weeks[at]));
}

function insertAt(list, at, item) {
  const next = [...list];
  next.splice(at, 0, item);
  return next;
}

// A drag's drop on another row: it takes that row's place, in that row's week.
export function dropRow(draft, key, overKey) {
  const from = placeOfRow(draft, key);
  const to = placeOfRow(draft, overKey);
  if (!from || !to || key === overKey) return draft;
  // Down into another week it lands after the row it was dropped on, where the list opened a gap for it.
  return placeRow(draft, key, to.week, to.week > from.week ? to.row + 1 : to.row);
}

// The grip's arrow keys: one place up or down, across a week's edge into the next week, empty or not.
export function stepRow(draft, key, dir) {
  const from = placeOfRow(draft, key);
  if (!from) return draft;
  const to = from.row + dir;
  if (to >= 0 && to < draft.weeks[from.week].rows.length) return placeRow(draft, key, from.week, to);
  const week = draft.weeks[from.week + dir];
  if (!week) return draft;
  return placeRow(draft, key, from.week + dir, dir > 0 ? 0 : week.rows.length);
}

export function moveToWeek(draft, key, weekKey) {
  const from = placeOfRow(draft, key);
  const to = draft.weeks.findIndex((w) => w.key === weekKey);
  if (!from || to === -1 || to === from.week) return draft;
  return placeRow(draft, key, to, draft.weeks[to].rows.length);
}

// The workout stays, with what people did in it; from here on it is another routine, with that one's own targets.
export function swapRow(draft, key, routine) {
  return withWeeks(draft, draft.weeks.map((w) => ({ ...w, rows: w.rows.map((r) => (r.key === key ? { key, id: r.id, routineId: routine.id, name: routine.name } : r)) })));
}

// The program with one routine swapped for another everywhere it comes up (the program page's Swap).
export function swapRequest(program, fromRoutineId, toRoutineId) {
  const request = programRequest(draftFromProgram(program));
  return { ...request, workouts: request.workouts.map((w) => (w.routineId === fromRoutineId ? { id: w.id, week: w.week, routineId: toRoutineId } : w)) };
}
