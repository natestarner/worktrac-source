// The routine builder's routes. Building or editing a routine is its own page (Nate, Dec 3), and
// adding exercises is a second screen of it, so the browser's Back leaves each one the way it
// leaves any other screen. All four render RoutineBuilder (App.jsx), which therefore stays mounted
// between the builder and its add screen.
export const ROUTINES_PATH = '/app/routines';
export const NEW_ROUTINE_PATH = `${ROUTINES_PATH}/new`;
const ADD_SUFFIX = '/add';

export function editRoutinePath(routineId) {
  return `${ROUTINES_PATH}/${encodeURIComponent(routineId)}/edit`;
}

// A routine over time: TrendsRoutinePage, opened from the Routines tab.
export function routineReportPath(routineId) {
  return `${ROUTINES_PATH}/${encodeURIComponent(routineId)}/report`;
}

export function addExercisesPath(builderPath) {
  return `${builderPath}${ADD_SUFFIX}`;
}

// What a path names: { routineId, adding } -- routineId null for a new routine -- or null for a
// path that is not the builder. Never throws (a hand-typed or truncated link), like
// searchRoute.js#exerciseIdFromPath: it runs during render.
export function builderRouteFromPath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(`${ROUTINES_PATH}/`)) return null;
  const adding = pathname.endsWith(ADD_SUFFIX);
  const base = adding ? pathname.slice(0, -ADD_SUFFIX.length) : pathname;
  if (base === NEW_ROUTINE_PATH) return { routineId: null, adding };
  const match = /^\/app\/routines\/(-?\d+)\/edit$/.exec(base);
  if (!match) return null;
  return { routineId: Number(match[1]), adding };
}

// The builder page itself (without /add) for a route.
export function builderPath(routineId) {
  return routineId == null ? NEW_ROUTINE_PATH : editRoutinePath(routineId);
}

// What the builder is opened with again for a draft of a program's routine (RoutineBuilder.jsx, `forProgram`).
export const builderState = (draft) => (draft.forProgram ? { fromProgram: { forProgram: true } } : null);

// A routine's own page (the routines list hand-off): its steps, Start and Edit. Opened from a card.
export function routinePagePath(routineId) {
  return `${ROUTINES_PATH}/${encodeURIComponent(routineId)}`;
}

// A shared routine inside the app (Duet loop 2): the /r/:code link once signed in, and where an
// Explore card opens. The code is the link's own (10 letters and digits).
export function sharedRoutinePath(code) {
  return `/app/shared/${encodeURIComponent(code)}`;
}
