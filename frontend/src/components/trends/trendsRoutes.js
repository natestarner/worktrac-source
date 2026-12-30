// An exercise's own page on Trends: /app/trends/exercise/<id>. A page rather than a sheet, so Back leaves it as it
// leaves any other screen.
export const TRENDS_PATH = '/app/trends';

export function trendsExercisePath(exerciseId) {
  return `${TRENDS_PATH}/exercise/${encodeURIComponent(exerciseId)}`;
}

// A routine's page here: TrendsRoutinePage, which the Routines tab opens at its own address (routineReportPath).
export function trendsRoutinePath(routineId) {
  return `${TRENDS_PATH}/routine/${encodeURIComponent(routineId)}`;
}

// What the page's back link says, by the screen that opened it. Opened by anything else (a reload with no screen
// behind it, a switch back to this person), it goes to Trends.
export const PROGRESS_FROM = {
  trends: 'Trends',
  prs: 'PRs',
  history: 'History',
  routine: 'Routine',
  family: 'Family',
  program: 'Program',
  log: 'Back to logging',
};

// The exercise a route parameter names: a number when it is one, so it compares equal to the ids in History, else
// the string of an exercise that has not synced yet. React Router has decoded it already, and leaves a malformed
// escape as it was.
export function exerciseIdFromParam(param) {
  return /^\d+$/.test(param ?? '') ? Number(param) : (param ?? null);
}
