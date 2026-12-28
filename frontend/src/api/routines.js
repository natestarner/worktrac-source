import { apiClient } from './client';

// The routines that live inside this person's programs come too, after the list (`programId` set), so
// everything that finds a routine by id finds those. What draws a LIST reads useRoutines' `routines`, which
// leaves them out.
export function listRoutines(personId) {
  return apiClient.get(`/api/people/${personId}/routines?programs=true`);
}

// ⚠️ `exercises` is the WHOLE TRUTH about the routine, targets included. The server rebuilds the
// routine from it, so an exercise sent without its target loses that target -- omitting one means
// "no target", never "leave what was there". Anything that edits a routine must round-trip what it
// read, not just the ids.
//
// Each entry: { id?, exerciseId, targetWeight?, targetReps?, targetUnit?, targetSets?, targetSetCount? }. `targetSets` (V176) is
// every round's target where they differ, [] where they don't; left out, the server keeps what it has.
// `targetRepsMax` (V221), on an entry and on each of its sets, is the top of a range of reps, 0 for one number; left
// out, the server keeps the range it has unless the reps under it changed.
// `targetSetCount` (V180) is a self-paced routine's number of sets, 0 for none; left out, the same.
// `id` (phase 1d) is the step's own id when
// it already exists, so a reorder keeps each step's identity; omit it for a new step.
//
// Alternatives (V182 to V184, routineDraft.js#personPart): `alternatives` [{ exerciseId, note }] are the
// routine's, `chosenExerciseId` and `alternativeTargets` the person's. Each left out is left as it is.
//
// The targets on each entry are the PERSON's own (phase 2a): the server writes them for `personId`
// alone, never for anybody else sharing a family routine. `family` (phase 2a) is the Family switch;
// absent means "leave it as it is", which is what every build before it sends.
//
// `routineType` (phase 3) is 'standard' or 'timed', and each entry also carries the step's shared
// settings { stepMode, durationSeconds, restAfterSeconds, note }. Sending a type is what tells the
// server those settings are the whole truth; a build that predates them sends none, and the server
// keeps what each step has (RoutineRequest#sendsStepSettings).
//
// `rounds`, `roundRestSeconds` and `roundRestUntilReady` (V147) are the Workout's repeats and the
// rest between them, and each entry carries its `section`; a build that predates them sends none,
// and the server keeps what the routine has.
//
// `tags` (V203) are the routine's tags by name, all of them, and `suggestedTagOff` (V204) says Huddle's
// suggested type was taken off. Each left out is left as it is, as a build from before them does.
//
// `circuits` (V206) are the Workout's circuits in order, [] for one plain group, and each entry says which by its
// place from 0 (`circuit`). Left out, the server keeps the routine's.
export function createRoutine(personId, request) {
  return apiClient.post(`/api/people/${personId}/routines`, routineBody(request));
}

export function updateRoutine(personId, routineId, request) {
  return apiClient.put(`/api/people/${personId}/routines/${routineId}`, routineBody(request));
}

function routineBody({ name, exercises, family, routineType, rounds, roundRestSeconds, roundRestUntilReady, tags, suggestedTagOff, circuits }) {
  return { name, exercises, family, routineType, rounds, roundRestSeconds, roundRestUntilReady, tags, suggestedTagOff, circuits };
}

// One person's own targets on a routine they may not change (a family routine somebody else
// manages): [{ stepId, targetWeight, targetReps, targetUnit, targetSets?, targetSetCount? }]. A step left out, or sent with
// nothing, has no targets of theirs afterwards. Tier-3 like every routine write.
export function saveRoutineTargets(personId, routineId, targets) {
  return apiClient.put(`/api/people/${personId}/routines/${routineId}/targets`, { targets });
}

// The exercise this person does at a step from now on, the step's own for none (V183): "Which one will you
// do?" and "Keep for next time". Theirs alone, idempotent and queued (KEEP_STEP_CHOICE).
export function chooseStepExercise(personId, routineId, stepId, exerciseId) {
  return apiClient.put(`/api/people/${personId}/routines/${routineId}/steps/${stepId}/choice`, { exerciseId });
}

// One target of theirs, from what they were looking at to what they took ({ weight, reps, unit }): a
// suggested weight, or its Undo. Queued (RAISE_TARGET), and the server leaves a target changed since alone.
export function raiseStepTarget(personId, routineId, stepId, { exerciseId, from, to }) {
  return apiClient.put(`/api/people/${personId}/routines/${routineId}/steps/${stepId}/target`, { exerciseId, from, to });
}

export function removeRoutine(personId, routineId) {
  return apiClient.delete(`/api/people/${personId}/routines/${routineId}`);
}

// routineIds must name every one of this person's routines, in the order they want them --
// the backend refuses a partial list rather than renumbering around the gaps.
export function reorderRoutines(personId, routineIds) {
  return apiClient.put(`/api/people/${personId}/routines/order`, { routineIds });
}

// letThemKnow (Pro): tell each person it lands on that they have a new routine.
export function copyRoutine(personId, routineId, targetPersonIds, { letThemKnow = false } = {}) {
  return apiClient.post(`/api/people/${personId}/routines/${routineId}/copy`, { targetPersonIds, letThemKnow });
}

// Phase 1d: a routine run ends with one ordinary queued write. The run itself was opened on the
// server by the first set that carried its key, so a key the server never saw is a no-op (204).
export function endRoutineRun(personId, key, endedAt) {
  return apiClient.put(`/api/people/${personId}/routine-runs/${encodeURIComponent(key)}/end`, { endedAt });
}

// How often a routine has been done and each step over time. An online read, cached like any query.
export function getRoutineReport(personId, routineId) {
  return apiClient.get(`/api/people/${personId}/routines/${routineId}/report`);
}
