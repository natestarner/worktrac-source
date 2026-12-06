// Words for routine runs (phase 1d): how often a routine has been done, how long a run took, and
// which time this one is. Pure, so the Routines list, the report, History's routine line and the
// Routine complete screen all say it the same way.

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

// History's routine line for a workout: "Push Day · 52 min", or just the name while the workout
// is still running. Null for a workout done without a routine.
export function routineLineFor(session) {
  if (!session?.routineName) return null;
  const length = formatRunLength(secondsBetween(session.startedAt, session.endedAt));
  return length ? `${session.routineName} · ${length}` : session.routineName;
}
