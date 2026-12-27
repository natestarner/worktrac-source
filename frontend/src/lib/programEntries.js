import { queryKeys } from '../api/queryKeys';
import { ENTRY } from '../utils/programPlan';
import { newId } from '../utils/id';
import { PROGRAM_ENTRY_MUTATION_KEY, dispatchDurableWrite } from './queryClient';

// Everything somebody does in a program goes through here: one queued write in every condition. Nothing is
// patched: the screens read the queue over the list they hold (hooks/usePrograms.js), so a list fetched while
// this waits can't hide it.

// Never before what this device already holds for them. A clock behind the server's would put a workout
// finished right after "Start over" before the start-over, which would then forget it.
function happenedAfter(client, { personId, programId }, at) {
  const program = (client.getQueryData(queryKeys.programs(personId)) ?? []).find((p) => p.id === programId);
  const entries = program?.mine?.entries ?? [];
  const last = entries[entries.length - 1];
  return new Date(Math.max(Date.parse(at), last ? Date.parse(last.happenedAt) + 1 : 0)).toISOString();
}

function record(client, { key = newId(), happenedAt = new Date().toISOString(), workoutId = null, routineName = null, ...entry }) {
  dispatchDurableWrite(client, PROGRAM_ENTRY_MUTATION_KEY, { ...entry, key, workoutId, routineName, happenedAt: happenedAfter(client, entry, happenedAt) });
}

// A slot as programPlan.js#planOf gives it: done somewhere else, skipped, or neither after all.
export function markSlot(client, { personId, programId, slot, kind }) {
  record(client, { personId, programId, kind, lap: slot.lap, week: slot.week, workoutId: slot.workout.id, routineName: slot.workout.name });
}

// Does a week again, jumps to one, or (the first) starts over.
export function goToWeek(client, { personId, programId, lap, week }) {
  record(client, { personId, programId, kind: ENTRY.GO_TO, lap, week });
}

// A workout started from a program is over, with something done in it. Named by its run, so whichever screen says
// it is over, and however often, it counts once. `run.program` is the slot it was started from (runSlot).
export function finishProgramWorkout(client, personId, run, endedAt) {
  const { programId, lap, week, workoutId } = run.program;
  record(client, {
    personId: Number(personId), programId, kind: ENTRY.DONE, lap, week, workoutId,
    routineName: run.routineName ?? null, key: run.key, happenedAt: endedAt ?? new Date().toISOString(),
  });
}

// What a routine run remembers of the program it was started from.
export function runSlot(programId, slot) {
  return { programId, lap: slot.lap, week: slot.week, workoutId: slot.workout.id };
}
