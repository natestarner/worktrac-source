import { queryKeys } from '../api/queryKeys';
import { DONE, ENTRY, activeProgram, planOf, withQueuedEntries, workoutTogether } from '../utils/programPlan';
import { newId } from '../utils/id';
import { byEnqueueOrder } from './outboxSequence';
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
  return { programId, lap: slot.lap, week: slot.week, weekNumber: slot.weekNumber, workoutId: slot.workout.id };
}

// The entries still waiting to sync, for either cache's filters: the hook watches them, `nextWorkoutAs` asks once.
export const queuedEntriesOf = (personId) => ({
  mutationKey: PROGRAM_ENTRY_MUTATION_KEY,
  predicate: (m) => m.state.status !== 'success' && String(m.state.variables?.personId) === String(personId),
});

// Somebody's programs with those entries over them.
export function withQueued(programs, queued) {
  if (queued.length === 0) return programs;
  const writes = [...queued].sort(byEnqueueOrder).map((m) => m.state.variables);
  return programs.map((p) => (p.mine ? { ...p, mine: { ...p.mine, entries: withQueuedEntries(p.mine.entries, writes.filter((w) => w.programId === p.id)) } } : p));
}

// The program somebody is doing and where they are in it, with what is still waiting to sync, or null.
function doingNow(client, personId) {
  const held = client.getQueryData(queryKeys.programs(personId)) ?? [];
  const program = activeProgram(withQueued(held, client.getMutationCache().findAll(queuedEntriesOf(personId))));
  return program && { program, plan: planOf(program) };
}

const routinesOf = (client, personId) => client.getQueryData(queryKeys.routines(personId)) ?? [];

// The slot a routine counts as for one person, however it was started: their OWN program's next workout, when this
// routine is it, or the one on their list that the program's copy was made from, else null. Never a later one, and
// never somebody else's place. `together`: the program workout (runSlot) somebody else started and they do with them. In
// the same program it counts for them too when they are behind (programPlan.js#workoutTogether).
export function nextWorkoutAs(client, personId, routineId, together = null) {
  const { program, plan } = doingNow(client, personId) ?? {};
  const next = plan?.next;
  if (!next) return null;
  const copy = routinesOf(client, personId).find((r) => r.id === next.workout.routineId);
  const isNext = [next.workout.routineId, copy?.listedRoutineId].some((id) => id != null && String(id) === String(routineId));
  const slot = isNext ? next : together?.programId === program.id ? workoutTogether(plan, together, routineId) : null;
  return slot && runSlot(program.id, slot);
}

// The program workout a run under way was started as, for somebody joining it: the first of its people who has one.
export const startedFrom = (people) => people?.find((p) => p.program)?.program ?? null;

// What a listed routine starts when their program's next workout is a copy of it: that copy, at its place, as Siri and
// the Watch start it (Nate, 2027-01-01). `from` is useRoutineStart's. Null for any other routine.
export function programsVersionOf(client, personId, listedId) {
  const { program, plan } = doingNow(client, personId) ?? {};
  const copy = plan?.next && routinesOf(client, personId).find((r) => r.id === plan.next.workout.routineId);
  if (copy?.listedRoutineId == null || String(copy.listedRoutineId) !== String(listedId)) return null;
  return { routine: copy, from: { slot: runSlot(program.id, plan.next), people: program.people } };
}

export const programNamed = (client, personId, programId) =>
  (client.getQueryData(queryKeys.programs(personId)) ?? []).find((p) => p.id === programId)?.name ?? null;

// Whether they have already done the workout somebody else is starting.
export function hasDone(client, personId, slot) {
  const { program, plan } = doingNow(client, personId) ?? {};
  return program?.id === slot.programId
    && plan.weeks.some((w) => w.lap === slot.lap && w.slots.some((s) => s.workout.id === slot.workoutId && s.state === DONE));
}
