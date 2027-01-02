// The program being made or edited (ProgramBuilder.jsx), and every change to it. Pure: each takes the draft and
// gives the next one, or the same object when nothing changes, so it can run inside the reducer.
//
//   { programId, name, note, timesAround, weeks: [{ key, name, note, rows: [{ key, id, routineId, name, targets,
//     planned }] }], changed, editedHere, nextKey, base }
//
// Every week is written out: `timesAround` is 1 here, whatever the program was made with (`asWeeks`). "Two weeks, three
// times" confused people, and a week that repeats can't differ (Nate, 2026-12-30).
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
//
// A program always has its own copy of every routine (Nate, 2026-12-30). A row's `routineId` is one of those, or a
// routine from the person's list, which the server copies when the program is saved. One of those can be changed
// before that, and the change is the program's alone: it waits in `changed`, by the listed routine's id, as
// routineDraft.js#heldEdit gives it, and goes with the save. A step new in it has an id below 0.
//
// A program can also have a second copy of a listed routine, just like it, beside a version changed here. Until the save
// its rows name it by an id of its own, below 0, and `again` says which listed routine each of those is of.

import { copyName } from '../../utils/copyName';
import { planBeneath } from '../../utils/planTargets';
import { DONE, planOf } from '../../utils/programPlan';
import { carriedTarget } from '../../utils/stepAlternatives';
import { routineChoices } from './routineChoices';

export const MAX_PROGRAM_WORKOUTS = 364; // seven a week (Program.WORKOUTS_MAX)
export const MAX_PROGRAM_WEEKS = 52;
const NEW_PROGRAM_WEEKS = 4; // so a new one shows what it is: weeks to fill

// From a program in the list, or null for a new one: weeks with nothing in them yet.
export const draftFromProgram = (program) => asWeeks(draftOf(program));

function draftOf(program) {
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
  const weekCount = program ? Math.max(1, ...rows.map((r) => r.week)) : NEW_PROGRAM_WEEKS;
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

/**
 * A program done several times around, with every week written out: the first time around keeps its workouts, and what
 * people did in them; the others are new ones. As much of it as fits. A draft kept from before this opens the same way.
 */
export function asWeeks(draft) {
  if (draft.timesAround <= 1) return draft;
  const { weeks } = draft;
  const fits = Math.min(Math.floor(MAX_PROGRAM_WEEKS / weeks.length), Math.floor(MAX_PROGRAM_WORKOUTS / Math.max(1, workoutCount(draft))));
  const laps = Math.max(1, Math.min(draft.timesAround, fits));
  let next = { ...draft, timesAround: 1 };
  for (let lap = 2; lap <= laps; lap += 1) {
    for (const { key: _key, rows, ...words } of weeks) {
      next = { ...withWeeks(next, [...next.weeks, { ...words, key: next.nextKey, rows: copies(rows, next.nextKey + 1) }]), nextKey: next.nextKey + 1 + rows.length };
    }
  }
  return isProgramDraftDirty(draft) ? next : { ...next, base: contentOf(next) };
}

// The same workouts again, as new ones: nobody has done anything in them.
const copies = (rows, firstKey) => rows.map((r, i) => ({ ...r, key: firstKey + i, id: null }));

// A workout's plan at the steps where it is somebody else's (utils/planTargets.js#planBeneath).
function plannedIn({ plan, targets }) {
  const own = new Map((targets ?? []).map((t) => [t.stepId, t]));
  const planned = (plan ?? []).filter((p) => planBeneath(own.get(p.stepId) ?? {}, p));
  return planned.length > 0 ? { planned } : {};
}

/** Whether saving this puts a workout people may have done in a week with another number. A week left empty closes up. */
export function movesWeeks(program, request) {
  const weeks = [...new Set(request.workouts.map((w) => w.week))];
  const weekOf = new Map(request.workouts.map((w) => [w.id, weeks.indexOf(w.week) + 1]));
  return program.workouts.some((w) => weekOf.has(w.id) && weekOf.get(w.id) !== w.week);
}

/**
 * What a save would take from somebody who is in the program: workouts they have finished that it no longer holds, and
 * the rest of it, when nothing they haven't done is left. `program` is theirs, `mine` included.
 */
export function savingTakes(program, request) {
  const kept = new Set(request.workouts.map((w) => w.id));
  const before = planOf(program);
  const after = planOf({ ...program, timesAround: request.timesAround, workouts: request.workouts.map((w, i) => ({ ...w, id: w.id ?? `new-${i}` })) });
  return {
    finished: before.weeks.some((w) => w.slots.some((s) => s.state === DONE && !kept.has(s.workout.id))),
    rest: !before.finished && after.finished,
  };
}

// Whether the program, as it is now, still is what this draft was made from (routineDraft.js#changedSinceOpened).
// The targets of a routine edited from inside this builder (`editedHere`) are left out: the server moves them along
// with its exercises, and somebody alone on one device was asked about their own change (Duet, 2027-01-01, R03).
export function changedSinceOpened(draft, program) {
  const now = draftFromProgram(program).base;
  if (now === draft.base || !draft.editedHere) return now !== draft.base;
  return withoutTargets(now, draft.editedHere) !== withoutTargets(draft.base, draft.editedHere);
}

/** The workouts of this save whose routine went with the last place somebody else took it out of, since this was opened. */
export function takenOut(draft, program, workouts) {
  const [, , , weeks] = JSON.parse(draft.base);
  const had = new Set(weeks.flatMap(([, , rows]) => rows.map(([, routineId]) => routineId)));
  const has = new Set(program.workouts.map((w) => w.routineId));
  return workouts.filter((w) => had.has(w.routineId) && !has.has(w.routineId));
}

// `contentOf`'s text with no targets for these routines.
function withoutTargets(content, routineIds) {
  const [name, note, timesAround, weeks, ...rest] = JSON.parse(content);
  const bare = ([id, routineId, targets]) => [id, routineId, routineIds.includes(routineId) ? null : targets];
  return JSON.stringify([name, note, timesAround, weeks.map(([title, text, rows]) => [title, text, rows.map(bare)]), ...rest]);
}

/** One of the program's own routines was saved while this was being edited. */
export const editedRoutine = (draft, routineId) => (usesRoutine(draft, routineId) ? { ...draft, editedHere: [...new Set([...(draft.editedHere ?? []), routineId])] } : draft);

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

function contentOf(draft) {
  const { name, note, timesAround, weeks } = draft;
  const changes = changesOf(draft);
  return JSON.stringify([
    name,
    note,
    timesAround,
    weeks.map((w) => [w.name?.trim() || null, w.note?.trim() || null, w.rows.map((r) => [r.id, r.routineId, r.targets ?? null])]),
    ...(changes.length > 0 ? [changes] : []),
  ]);
}

const usesRoutine = (draft, routineId) => draft.weeks.some((w) => w.rows.some((r) => r.routineId === routineId));

// The changes to routines that are still in the program, as a save sends them.
// So are its further copies of one (`again`), changed or not.
const changesOf = (draft) => [
  ...Object.values(draft.changed ?? {})
    .filter(({ routine }) => draft.again?.[routine.id] == null && usesRoutine(draft, routine.id))
    .map(({ routine, request }) => ({ routineId: routine.id, changes: request })),
  ...Object.entries(draft.again ?? {})
    .filter(([id]) => usesRoutine(draft, Number(id)))
    .map(([id, routineId]) => ({ routineId, namedAs: Number(id), ...(draft.changed?.[id] ? { changes: draft.changed[id].request } : {}) })),
];

/** Whether this is a listed routine being made the program's own here, whose changes wait for the program's save. */
export const isWaitingFor = (draft, routineId) => isUsableProgramDraft(draft) && usesRoutine(draft, routineId);

/** The listed routines changed in this draft, and its further copies of them, as they will be in the program. */
export function draftRoutines(draft, routines) {
  const copies = Object.entries(draft?.again ?? {}).flatMap(([id, routineId]) => {
    const listed = routines.find((r) => r.id === routineId);
    return listed ? [{ ...listed, id: Number(id), listedRoutineId: routineId }] : [];
  });
  return [...copies, ...Object.values(draft?.changed ?? {}).map(({ routine }) => ({ ...routine, editedInProgram: true }))];
}

/** What was picked, by the id the program is to know it by (routineChoices.js#takes): { draft, id }. */
function withCopyOf(draft, routine) {
  if (routine.takes === undefined) return { draft, id: routine.id };
  if (routine.takes != null) return { draft, id: routine.takes };
  const id = -draft.nextKey;
  return { draft: { ...draft, nextKey: draft.nextKey + 1, again: { ...draft.again, [id]: routine.id } }, id };
}

/** The builder's changes to a listed routine, kept for the program's save. `held`: routineDraft.js#heldEdit. */
export function changeRoutine(draft, held) {
  const { id, name } = held.routine;
  const renamed = withWeeks(draft, draft.weeks.map((w) => ({ ...w, rows: w.rows.map((r) => (r.routineId === id ? { ...r, name } : r)) })));
  return carryReplaced({ ...renamed, changed: { ...draft.changed, [id]: held } }, id, held.replaced);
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
    ...(changesOf(draft).length > 0 ? { routines: changesOf(draft) } : {}),
  };
}

const weekWords = (draft) =>
  draft.weeks
    .map((w, i) => ({ week: i + 1, name: w.name?.trim() || null, note: w.note?.trim() || null, empty: w.rows.length === 0 }))
    .filter((w) => !w.empty && (w.name || w.note))
    .map(({ week, name, note }) => ({ week, name, note }));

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
  let next = draft;
  const ids = fits.map((r) => {
    const taken = withCopyOf(next, r);
    next = taken.draft;
    return taken.id;
  });
  const added = fits.map((r, i) => ({ key: next.nextKey + i, id: null, routineId: ids[i], name: r.name }));
  return { ...inWeek(next, weekKey, (rows) => [...rows, ...added]), nextKey: next.nextKey + added.length };
}

/** A routine from the Routines tab, as its row in the add screen would put it in this week: the one on that tab. */
export function addRoutine(draft, weekKey, routine, { routines, everyRoutine }) {
  const uses = draft.weeks.flatMap((w, i) => w.rows.map((r) => ({ routineId: r.routineId, week: i + 1 })));
  const routineById = new Map([...everyRoutine, ...draftRoutines(draft, routines)].map((r) => [r.id, r]));
  const row = routineChoices({ uses, routineById, routines }).yours.find((r) => r.id === routine.id);
  return addWorkouts(draft, weekKey, [row?.versions.find((v) => !v.here) ?? routine]);
}

/** One just like this program, for the same person, as a new one: its weeks and their numbers, and nothing done in it. */
export function duplicateRequest(program, programs) {
  const draft = draftFromProgram(program);
  const weeks = draft.weeks.map((w) => ({ ...w, rows: w.rows.map((r) => ({ ...r, id: null })) }));
  return { ...programRequest({ ...draft, weeks }), name: copyName(program.name, programs.map((p) => p.name)), copyOf: program.id };
}

/** Longer adds empty weeks at the end; shorter takes the last ones away, with what is in them. */
export function setWeekCount(draft, n) {
  const count = Math.min(MAX_PROGRAM_WEEKS, Math.max(1, n));
  if (count === draft.weeks.length) return draft;
  if (count < draft.weeks.length) return withWeeks(draft, draft.weeks.slice(0, count));
  const added = Array.from({ length: count - draft.weeks.length }, (_, i) => ({ key: draft.nextKey + i, name: '', note: '', rows: [] }));
  return { ...withWeeks(draft, [...draft.weeks, ...added]), nextKey: draft.nextKey + added.length };
}

// Undoing a shorter length: the weeks it took go back to the end, in place of any empty ones added since.
export function putBackLength(draft, was) {
  const lost = was.weeks.filter((w) => !draft.weeks.some((d) => d.key === w.key));
  const kept = [...draft.weeks];
  while (kept.length > 1 && kept.length + lost.length > was.weeks.length && kept[kept.length - 1].rows.length === 0) kept.pop();
  return lost.length === 0 ? draft : withWeeks(draft, [...kept, ...lost].slice(0, MAX_PROGRAM_WEEKS));
}

const fits = (draft) => workoutCount(draft) <= MAX_PROGRAM_WORKOUTS;

/**
 * One week as it is, in place of what other weeks have: new workouts, with nothing done in them, and its name and note
 * where the other has none of its own. The same draft when a program can't hold them.
 */
export function copyWeekInto(draft, weekKey, intoKeys) {
  const source = draft.weeks.find((w) => w.key === weekKey);
  if (!source) return draft;
  let { nextKey } = draft;
  const weeks = draft.weeks.map((w) => {
    if (w === source || !intoKeys.includes(w.key)) return w;
    const rows = copies(source.rows, nextKey);
    nextKey += rows.length;
    return { ...w, name: w.name || source.name, note: w.note || source.note, rows };
  });
  const next = { ...withWeeks(draft, weeks), nextKey };
  return fits(next) ? next : draft;
}

/** One workout again, last in each of these weeks. The same draft when a program can't hold them. */
export function copyWorkoutInto(draft, key, intoKeys) {
  const row = rowOf(draft, key);
  if (!row) return draft;
  let { nextKey } = draft;
  const weeks = draft.weeks.map((w) => (intoKeys.includes(w.key) ? { ...w, rows: [...w.rows, ...copies([row], nextKey++)] } : w));
  const next = { ...withWeeks(draft, weeks), nextKey };
  return fits(next) ? next : draft;
}

/** How many weeks can be copied into the ones after them: the first ones, all with routines, when every later one is empty. */
export function weeksToCopy(draft) {
  const firstEmpty = draft.weeks.findIndex((w) => w.rows.length === 0);
  if (firstEmpty < 1 || draft.weeks.slice(firstEmpty).some((w) => w.rows.length > 0)) return 0;
  return firstEmpty;
}

/** Those weeks, over and over, to the end. */
export function copyIntoRest(draft) {
  const from = weeksToCopy(draft);
  if (!from) return draft;
  let next = draft;
  for (let i = from; i < draft.weeks.length; i += 1) {
    const copied = copyWeekInto(next, draft.weeks[i % from].key, [draft.weeks[i].key]);
    if (copied === next) return draft;
    next = copied;
  }
  return next;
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
  const { draft: next, id } = withCopyOf(draft, routine);
  return withWeeks(next, next.weeks.map((w) => ({ ...w, rows: w.rows.map((r) => (r.key === key ? { key, id: r.id, routineId: id, name: routine.name } : r)) })));
}

// The program with one routine swapped for another everywhere it comes up (the program page's Swap).
export function swapRequest(program, fromRoutineId, routine) {
  const { draft, id } = withCopyOf(draftOf(program), routine);
  const request = programRequest(draft); // its length stays as it is, however it was made
  return {
    ...request,
    workouts: request.workouts.map((w) => (w.routineId === fromRoutineId ? { id: w.id, week: w.week, routineId: id } : w)),
    ...(id < 0 ? { routines: [{ routineId: routine.id, namedAs: id }] } : {}),
  };
}
