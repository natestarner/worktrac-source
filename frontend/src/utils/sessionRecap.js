// Ending a workout used to say only "Workout ended. Logging a set anytime starts a new one." --
// a state transition, while the session's own numbers sat unused in the cache. This turns that
// moment into an acknowledgement of what was actually done.
//
// Pure and hook-free (modelled on utils/formulas.js and components/trends/exerciseMetrics.js) so
// the wording can be unit tested without rendering anything.
//
// Warmth here is carried by naming the work, not by praising it: 3 exercises, 12 sets, 47 minutes
// tells you something true that you would otherwise have to go and look up. A "Nice work!" would
// be the gamification the design system deliberately avoids.

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

// Whole minutes under an hour, then "1 hr 12 min". Never seconds: a workout measured in seconds is
// noise, and `null` below suppresses the whole clause for one that short.
export function formatWorkoutDuration(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < MINUTE_MS) return null;
  const hours = Math.floor(elapsedMs / HOUR_MS);
  const minutes = Math.floor((elapsedMs % HOUR_MS) / MINUTE_MS);
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} hr`;
  return `${hours} hr ${minutes} min`;
}

// The end-workout card's stats: [{ value, label }]. Returns null when there is nothing worth
// reporting, and then there is no card at all rather than "0 exercises · 0 sets". Ending a workout
// you logged nothing into is a real case -- a mis-tap on "Log set" that was then deleted, or a
// session started by someone else's set on a shared device -- and congratulating it would be worse
// than staying quiet (SessionBar says the plain sentence instead).
//
// The card shows each value as a bare number over its unit, so the time is "41" over "minutes",
// or "1:12" over "hours" from an hour on -- not "1 hr 12 min", which would be the only value on the
// card with words in it. Under a minute, the time is left off (formatWorkoutDuration's rule).
export function sessionRecapTiles({ exerciseCount = 0, setCount = 0, elapsedMs = null } = {}) {
  if (setCount <= 0) return null;
  return withDuration(
    [
      { value: String(exerciseCount), label: exerciseCount === 1 ? 'exercise' : 'exercises' },
      { value: String(setCount), label: setCount === 1 ? 'set' : 'sets' },
    ],
    elapsedMs,
  );
}

// A routine's card when its workout began before it (EndWorkoutSheet's routine form): the steps
// done and the run's time. The sets of the workout are not the routine's then, and History does not
// say which of them were, so the card counts what the routine itself knows. Null with no step done.
export function routineRecapTiles({ doneCount = 0, total = 0, elapsedMs = null } = {}) {
  if (doneCount <= 0) return null;
  return withDuration([{ value: `${doneCount}/${total}`, label: total === 1 ? 'step' : 'steps' }], elapsedMs);
}

// The time tile, in the card's bare-number form, appended when there is a minute to report.
function withDuration(tiles, elapsedMs) {
  if (formatWorkoutDuration(elapsedMs)) {
    const minutes = Math.floor(elapsedMs / MINUTE_MS);
    if (minutes < 60) {
      tiles.push({ value: String(minutes), label: minutes === 1 ? 'minute' : 'minutes' });
    } else {
      tiles.push({ value: `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`, label: 'hours' });
    }
  }
  return tiles;
}

// Milliseconds from a session's start to now, or null when the start is missing or nonsensical.
// A provisional offline session carries the client's own clientLoggedAt as startedAt, so this is
// honest in every connectivity mode -- see SessionBar's header comment.
export function sessionElapsedMs(startedAt, now = Date.now()) {
  if (!startedAt) return null;
  const started = new Date(startedAt).getTime();
  if (!Number.isFinite(started)) return null;
  const elapsed = now - started;
  // A negative elapsed means the device clock moved backwards between the set and now (a manual
  // clock change, or an NTP correction). Reporting "-3 min" is worse than reporting no duration.
  return elapsed >= 0 ? elapsed : null;
}

// A run's length: from its start to its END once it has one (a timed run stamps `endedAt` when it
// reaches its review), else to now. Measured to now, the same family run read 1 minute on the phone
// that reviewed first and 2 on the one that reviewed a minute later (Duet, 2026-12-18, F5).
export function runElapsedMs(run, now = Date.now()) {
  const ended = run.endedAt ? new Date(run.endedAt).getTime() : NaN;
  return sessionElapsedMs(run.startedAt, Number.isFinite(ended) ? ended : now);
}
