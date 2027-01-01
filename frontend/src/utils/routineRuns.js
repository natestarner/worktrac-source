// Words for routine runs (phase 1d): how often a routine has been done, how long a run took, and
// which time this one is. Pure, so the Routines list, the report, History's routine line and the
// routine's end sheet all say it the same way.

// "Done once", "Done 6 times". Nothing for a routine never done: an empty line says that.
export function timesDoneLabel(timesDone) {
  const n = Number(timesDone) || 0;
  if (n <= 0) return null;
  return n === 1 ? 'Done once' : `Done ${n} times`;
}

// 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st.
export function ordinal(n) {
  const v = Math.abs(Math.trunc(Number(n) || 0));
  const tens = v % 100;
  if (tens >= 11 && tens <= 13) return `${v}th`;
  switch (v % 10) {
    case 1:
      return `${v}st`;
    case 2:
      return `${v}nd`;
    case 3:
      return `${v}rd`;
    default:
      return `${v}th`;
  }
}

// "52 min", "1 h 5 min", "2 h". Under a minute reads as "1 min": a run is never shown as nothing.
// Null for anything that is not a positive length (a run with no time measured).
export function formatRunLength(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return null;
  const minutes = Math.max(1, Math.round(s / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// Seconds between two ISO instants, or null.
export function secondsBetween(startIso, endIso) {
  if (!startIso || !endIso) return null;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : null;
}

// Which time this run is, from the routine as the Routines list last read it. The server counts a
// run once one of its sets has landed, so a run still queued (or whose first set landed after the
// list was read) is not in `timesDone` yet: `lastRunKey` says whether it is.
export function nthTimeOf(routine, runKey) {
  if (!routine) return null;
  const done = Number(routine.timesDone) || 0;
  return routine.lastRunKey && routine.lastRunKey === runKey ? done : done + 1;
}

// A workout's exercises as History groups them: [{ kind, name, entries }], in this order --
//   'routine'  one per routine done in the workout, in the order they were first logged, under its name
//   'added'    the exercises logged in the same workout but in no routine, last
//   'plain'    one list. Under nothing when none of its exercises was in a routine (`routineName` null),
//              even if the workout carries a routine's name: one was started, and only other exercises were
//              logged. Under the workout's routine name when they don't say (`routineName` missing:
//              History cached by a build before it)
//
// An exercise done in two routines is listed under each, with that routine's sets (`session.parts`, sent only
// for such a workout). Each listing is the entry with `sets` cut down, `setAt` (where those sets are
// in the whole entry, which is how the record marks are filed) and `again` from its second listing on.
//
// A routine done twice in one workout, as two of a program's are, is a group for each time, with that time's sets
// (Nate, 2027-01-01). They were one, which read as a single week with twice the sets.
//
// `entries` may be fewer than the workout's (a search), so what kind of workout it is comes from
// `session.entries`: a search that leaves only an added exercise must still say it was added.
export function groupByRoutine(session, entries) {
  const all = session?.entries ?? [];
  if (!all.some((e) => e.routineName)) {
    const unknown = all.every((e) => e.routineName === undefined);
    return entries.length ? [{ kind: 'plain', name: (unknown && session?.routineName) || null, entries }] : [];
  }
  const routines = new Map();
  const added = [];
  for (const entry of session.parts ? splitByPart(session.parts, entries) : entries) {
    if (!entry.routineName) added.push(entry);
    else if (routines.has(entry.routineName)) routines.get(entry.routineName).push(entry);
    else routines.set(entry.routineName, [entry]);
  }
  const groups = [...routines].flatMap(([name, list]) => eachTime(session.runs, { kind: 'routine', name, entries: list }));
  if (added.length) groups.push({ kind: 'added', name: null, entries: added });
  return groups;
}

// The program a group's routine was done in, { id, name, week } as they were that day (HistoryRunDto), or null.
export function programOf(session, group) {
  if (group.kind !== 'routine') return null;
  if (group.program !== undefined) return group.program;
  return session.runs?.find((run) => run.routineName === group.name && run.program)?.program ?? null;
}

// One group for each time its routine was done, or the group as it is for the one time nearly every workout has. Carried
// on after a pause it is still the one time, as in Trends (routineTrends.js#carriedOn). A set in none of them, logged
// after the routine was over, stays with the exercise's last time.
function eachTime(runs, group) {
  const times = [];
  for (const { routineId, routineName, parts, program } of runs ?? []) {
    if (routineName !== group.name || !parts) continue;
    const before = times.filter((t) => t.routineId === routineId).pop();
    const sets = new Map(parts.map((part) => [part.exerciseId, part.sets]));
    if (before && ![...sets.keys()].some((id) => before.sets.has(id))) sets.forEach((at, id) => before.sets.set(id, at));
    else times.push({ routineId, program: program ?? null, sets });
  }
  if (times.length < 2) return [group];
  const cut = times.map(({ program }) => ({ ...group, program, entries: [] }));
  for (const entry of group.entries) {
    const setAt = entry.setAt ?? entry.sets.map((_, i) => i);
    const timeOf = (at) => times.findIndex((t) => t.sets.get(entry.exerciseId)?.includes(at));
    const last = Math.max(0, times.map((t) => t.sets.has(entry.exerciseId)).lastIndexOf(true));
    let again = entry.again ?? false;
    cut.forEach((into, n) => {
      const at = setAt.filter((i) => (timeOf(i) === -1 ? last : timeOf(i)) === n);
      if (at.length === 0) return;
      into.entries.push({ ...entry, sets: at.map((i) => entry.sets[setAt.indexOf(i)]), setAt: at, again });
      again = true;
    });
  }
  return cut.filter(({ entries }) => entries.length > 0);
}

function splitByPart(parts, entries) {
  const byExercise = new Map(entries.map((entry) => [entry.exerciseId, entry]));
  const listed = new Set();
  return parts.flatMap(({ exerciseId, routineName, sets: setAt }) => {
    const entry = byExercise.get(exerciseId);
    if (!entry) return [];
    const again = listed.has(exerciseId);
    listed.add(exerciseId);
    return [{ ...entry, routineName, sets: setAt.map((i) => entry.sets[i]), setAt, again }];
  });
}
