// Timed routines (V127/V128): the one place the client reads a routine's type and a step's timed
// settings.
//
// A routine is 'standard' (every routine before Dec 2026: today's editor and Log flow, unchanged)
// or 'timed' (each step is one set, run by the full-screen player). A step of a timed routine has:
//   stepMode               'timed' (counts down, moves on by itself) | 'open' (until done: shows the
//                          target and waits for Done) | null (not configured yet)
//   targetDurationSeconds  the countdown for a timed step
//   restAfterSeconds       rest after the step (null and 0 both mean none)
//   targetNote             a short cue ("level 8")
// plus the V77 weight/reps target every routine step already had.
//
// ⚠️ Cardio targets (distance, calories, incline, speed) will be more fields in STEP_SETTING_FIELDS.
// Everything that copies a step's settings (the editor's rows, Duplicate, the save request) goes
// through stepSettingsOf, so a new field is carried everywhere by adding it to that list once.

export const ROUTINE_STANDARD = 'standard';
export const ROUTINE_TIMED = 'timed';

export const STEP_TIMED = 'timed';
export const STEP_OPEN = 'open';

export const STEP_SETTING_FIELDS = ['stepMode', 'targetDurationSeconds', 'restAfterSeconds', 'targetNote'];

// The step's timed settings, each one null when absent (a routine cached before V128 has none of the
// fields at all; null is what the server reads as "not set").
export function stepSettingsOf(step) {
  const settings = {};
  for (const field of STEP_SETTING_FIELDS) settings[field] = step?.[field] ?? null;
  return settings;
}

// What a save sends as `routineType`, or undefined to send nothing.
//
// ⚠️ undefined, NOT 'standard', for a routine whose type this device never read (a list cached
// before the field existed). Sending 'standard' there would tell the server this save is the whole
// truth, and it would flatten a timed routine that another device made. Sending nothing makes the
// server keep the type and every step's settings (RoutineService.update). A NEW routine has nothing
// to lose, so it is standard unless the editor says otherwise.
export function savedRoutineType(routine, chosenType) {
  if (chosenType === ROUTINE_TIMED || chosenType === ROUTINE_STANDARD) return chosenType;
  if (!routine) return ROUTINE_STANDARD;
  return isKnownRoutineType(routine.routineType) ? routine.routineType : undefined;
}

function isKnownRoutineType(type) {
  return type === ROUTINE_STANDARD || type === ROUTINE_TIMED;
}

// Anything unknown (missing, or a type a newer server added) reads as standard everywhere a routine
// is SHOWN or RUN: today's flow is the one that works for every routine.
export function isTimedRoutine(routine) {
  return routine?.routineType === ROUTINE_TIMED;
}
