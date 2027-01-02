// What the iPhone tells the Apple Watch: who is training, their routines, every exercise there is, and the
// numbers already filled in for each set. The Watch works from this alone, with the phone locked and this
// page frozen, so it holds everything a whole workout needs and nothing that has to be asked for.
//
// Built from what this device already holds, so it is the same in every connectivity mode.
import { computePrefillDraft, convertWeight, isWorkingSet, setHasNumbers, targetIn, warmupsAsSets } from './formulas';
import { isFromTimedRoutine, lastKnownNumbers } from './exerciseSummaryFromHistory';
import { searchable } from './exerciseSearch';
import { isTempExerciseId, resolveExerciseId } from '../lib/exerciseIdMap';
import { isTempSetId, resolveSetId } from '../lib/setIdMap';
import { drawingKeyOf } from './exerciseImage';
import { isBodyweightLoad } from './exerciseLoad';
import { exerciseMuscles, muscleName } from './muscles';
import { recentExerciseIds } from './recentExercises';
import { countsAt } from './routineProgress';
import { WARMUP, isTimedRoutine, sectionOf, stepTarget, stepTargetText } from './timedSteps';
import { loopAt } from './routineLoops';
import { hasAlternatives, stepAsDone, stepOptions } from './stepAlternatives';
import { formatTarget } from './formatSet';
import { openingTarget } from './planTargets';
import { programWorkoutOf } from './programPlan';
import { resolveRestTargetSeconds } from './restTarget';
import { watchPlay } from './watchTimed';

export const WATCH_PLAN_VERSION = 1;

// iOS caps what it hands a Watch at 256 KB. Numbers go along for the exercises someone is likely to
// pick; any other still opens, and starts from nothing.
const EXERCISES_WITH_NUMBERS = 100;
// Shared out where there are many people, such as a trainer's clients.
const NUMBERS_IN_ALL = 1500;
const RECENT_SHOWN = 12;
// A glance on a wrist, not the whole of a long note.
const NOTE_LENGTH = 280;

// The numbers the Watch fills in come from the same two places as the Log screen's
// (formulas.js#computePrefillDraft): last time's sets, then today's last one. It gets both lists and
// walks them itself, since it logs sets this page doesn't know about yet.
const inUnit = (weight, from, unit) => Math.round((convertWeight(Number(weight ?? 0), from || 'lb', unit) ?? 0) * 100) / 100;
const setFacts = (unit) => (set) => ({
  weight: inUnit(set.weight, set.unit, unit),
  reps: set.reps ?? 0,
  seconds: set.durationSeconds ?? null,
  // Tells the Watch which of these it logged itself.
  at: loggedAt(set),
  ...(isWorkingSet(set) ? {} : { warmup: true }),
});
// Today's can be corrected on the Watch, by their id, where this page has it. Not one in another unit: the
// Watch works in this one.
// A number that wasn't recorded (a timed routine's round) is said so, with the time a rep exercise took: the Watch's
// list read "BW × 0", and the next set started from that 0. Sent only when they apply, beside the same weight and
// reps as before, so a Watch app from before them reads the plan as it always did.
const unrecorded = (set) => ({
  ...(set.weightNotRecorded ? { noWeight: true } : {}),
  ...(set.repsNotRecorded ? { noReps: true } : {}),
  ...(set.elapsedSeconds != null && set.durationSeconds == null ? { took: set.elapsedSeconds } : {}),
});
// `step` is the step of the routine under way it was logged at (`stepOfSet`, by the set's id on this page). The
// Watch lists each exercise's sets in its workout, and with an exercise in the routine twice only this says which
// step one belongs to before it is saved. Optional: a Watch app from before it reads the plan as it always did.
const todayFacts = (unit, stepOfSet) => (set) => {
  const id = resolveSetId(set.id);
  const step = stepOfSet?.get(String(set.id)) ?? stepOfSet?.get(String(id));
  const facts = { ...setFacts(unit)(set), ...unrecorded(set), ...(step != null ? { step } : {}) };
  if (isTempSetId(id)) return { ...facts, waiting: true }; // still in this phone's queue
  return { ...facts, ...(id != null && (set.unit || 'lb') === unit ? { id } : {}) };
};
// With the server's id where there is one, so the Watch knows it when it deletes that set.
const stepSet = ({ id, stepId }) => {
  const setId = resolveSetId(id);
  return { id: String(id), stepId, ...(isTempSetId(setId) ? {} : { setId }) };
};
const noteOf = (note) => {
  const text = (note ?? '').trim();
  return text ? { note: text.length > NOTE_LENGTH ? `${text.slice(0, NOTE_LENGTH - 1).trimEnd()}…` : text } : {};
};
const loggedAt = (set) => Date.parse(set.createdAt ?? set.loggedAt) || null;

const known = (id) => !isTempExerciseId(resolveExerciseId(id));

/** Every exercise the Watch can find, with what it is found by (exerciseSearch.js). */
export function watchExercises(exercises) {
  const found = new Set(searchable(exercises));
  return exercises.filter((e) => known(e.id)).map((e) => ({
    id: resolveExerciseId(e.id),
    name: e.name,
    hold: e.trackingType === 'duration',
    bodyweight: isBodyweightLoad(e.loadType),
    aliases: e.aliases ?? [],
    muscles: exerciseMuscles(e).primary.map(muscleName).filter(Boolean),
    ...(drawingKeyOf(e) ? { image: drawingKeyOf(e) } : {}),
    // Behind the household's own of the same name: known, but never listed.
    ...(found.has(e) ? {} : { hidden: true }),
  }));
}

// For each exercise, last time's sets and what came after it that day. One walk over a History that is
// already newest first (exerciseSummaryFromHistory.js#deriveLastSession is the same rule for one): a workout
// saved without any numbers gives way to the one before it that has some. The sets are what the Watch starts
// from, so they are the last ones outside a timed routine where there are any (#startingSession). Its `warmups`
// are the last there were, in whichever workout.
function lastTimes(history, liveSessionId) {
  const found = new Map();
  const starts = new Map();
  const warmed = new Map();
  for (const session of history ?? []) {
    if (liveSessionId && session.id === liveSessionId) continue;
    (session.entries ?? []).forEach((entry, i) => {
      const id = resolveExerciseId(entry.exerciseId);
      const warmups = warmupsAsSets(entry.sets);
      if (!warmed.has(id) && warmups.some(setHasNumbers)) warmed.set(id, warmups);
      const known = found.get(id);
      const sets = (entry.sets ?? []).filter(isWorkingSet);
      const own = starts.has(id) ? [] : sets.filter((set) => !isFromTimedRoutine(set));
      if (own.some(setHasNumbers)) starts.set(id, own);
      const hasNumbers = sets.some(setHasNumbers);
      if (known && (known.hasNumbers || !hasNumbers)) return;
      found.set(id, { exerciseId: entry.exerciseId, sets, hasNumbers });
    });
  }
  for (const [id, sets] of starts) found.get(id).sets = sets;
  for (const [id, warmups] of warmed) found.get(id).warmups = warmups;
  return found;
}

// Last time's sets as the Watch starts from them. One a timed routine saved with a number nobody knew has a 0
// there, and is given what the Log screen would fill in instead (formulas.js#computePrefillDraft): "BW × 0" was
// ready to log.
function lastFacts({ exerciseId, sets }, { history, liveSessionId, unit }) {
  if (!sets.some((s) => s.weightNotRecorded || s.repsNotRecorded)) return sets.map(setFacts(unit));
  const earlier = lastKnownNumbers(history, exerciseId, liveSessionId);
  return sets.map((set, i) => {
    const { weight, reps } = computePrefillDraft({ sets }, sets.slice(0, i), unit, earlier);
    return { ...setFacts(unit)(set), weight: inUnit(weight, unit, unit), reps };
  });
}

// Warm-ups go along, marked, only for an exercise in the warm-up of one of their routines (`warming`), which is
// where the Watch starts from them, and for one never done as anything else.
function numbers({ history, liveSessionId, entries, unit, ids, notes, most, warming, stepOfSet }) {
  const last = lastTimes(history, liveSessionId);
  const today = new Map(entries.map((e) => {
    const id = resolveExerciseId(e.exerciseId);
    return [id, warming.has(id) ? e.sets : e.sets.filter(isWorkingSet)];
  }));
  const lastOf = (id, { exerciseId, sets, hasNumbers, warmups = [] }) => {
    const facts = (some) => lastFacts({ exerciseId, sets: some }, { history, liveSessionId, unit });
    return [
      ...(warming.has(id) || !hasNumbers ? facts(warmups).map((fact) => ({ ...fact, warmup: true })) : []),
      ...facts(sets),
    ];
  };
  const wanted = [...new Set([...today.keys(), ...ids, ...last.keys(), ...notes.keys()])].filter(known).slice(0, most);
  const facts = {};
  for (const id of wanted) {
    if (!last.has(id) && !today.has(id) && !notes.has(id)) continue;
    const before = last.get(id);
    facts[id] = {
      last: before ? lastOf(id, before) : [],
      today: (today.get(id) ?? []).map(todayFacts(unit, stepOfSet)),
      ...noteOf(notes.get(id)),
    };
  }
  return facts;
}

// The workout under way, routine or not, and the exercise it is at.
function workoutNow(session, entries) {
  if (!session) return null;
  let latest = null;
  for (const entry of entries) {
    if (!known(entry.exerciseId)) continue;
    for (const set of entry.sets) {
      const at = loggedAt(set);
      if (at && !(at <= latest?.at)) latest = { at, exerciseId: resolveExerciseId(entry.exerciseId) };
    }
  }
  const startedAt = Date.parse(session.startedAt) || latest?.at;
  if (latest) return { startedAt, ...latest };
  // History's sets carry no time. It is still a workout, from when it started.
  const [last] = entries.filter((e) => e.sets.length && known(e.exerciseId)).slice(-1);
  return last && startedAt ? { startedAt, at: startedAt, exerciseId: resolveExerciseId(last.exerciseId) } : null;
}

/** A routine the Watch can run: every exercise known to the server. */
export function runsOnWatch(routine) {
  const steps = routine?.exercises ?? [];
  return steps.length > 0 && steps.every((s) => known(s.exerciseId));
}

// A plan's reps (planTargets.js) are shown, and open the sets only of somebody who has never done the exercise
// (`isNew`), as on the Log screen. `loop` is a superset or circuit to go around (routineLoops.js), by where its first step is.
function aimsOf(step, exercise, unit, loop, isNew) {
  const target = stepTarget(step, exercise, loop?.rounds);
  const group = loop ? { sets: loop.rounds, ...(loop.around ? { loop: loop.steps[0] } : {}) } : {};
  if (!target) return { target: null, ...group };
  return {
    target: stepTargetText(targetIn(step, unit), exercise, loop?.rounds) || null,
    sets: target.count,
    aims: target.sets.map((t) => ({
      weight: t.targetWeight == null ? null : inUnit(t.targetWeight, t.targetUnit, unit),
      reps: openingTarget(target, t, !isNew).targetReps,
    })),
    ...group,
  };
}

// What else a step can be done with, the routine's own exercise first, each with this person's target for it.
// Only where there is a choice, or one was made: most steps have none.
const othersOf = (step) =>
  hasAlternatives(step) || step.insteadOf ? stepOptions(step, step).filter((o) => String(o.exerciseId) !== String(step.exerciseId) && known(o.exerciseId)) : [];

function watchRoutine(routine, { person, unit, exercisesById, playsTimed, isNew, nextIn }) {
  const timed = playsTimed && isTimedRoutine(routine);
  const steps = routine.exercises.map((step, i) => {
    const exerciseId = resolveExerciseId(step.exerciseId);
    const exercise = exercisesById[exerciseId] ?? exercisesById[step.exerciseId];
    const others = isTimedRoutine(routine) ? [] : othersOf(step).map((option) => {
      const id = resolveExerciseId(option.exerciseId);
      const { sets, aims } = aimsOf(stepAsDone(step, option), exercisesById[id], unit, loopAt(routine, i), isNew(option.exerciseId));
      return { exerciseId: id, sets, aims };
    });
    return {
      stepId: step.id ?? null,
      exerciseId,
      name: step.exerciseName ?? exercise?.name ?? 'Exercise',
      hold: exercise?.trackingType === 'duration',
      bodyweight: isBodyweightLoad(exercise?.loadType),
      // An untimed routine's target also says how many sets and what each starts from, which the Watch
      // fills in by the Log screen's rule (WatchWorkout.draft). `aims` has one entry per set, or the one
      // that is for every set.
      ...(isTimedRoutine(routine) ? { target: formatTarget(targetIn(step, unit)) } : aimsOf(step, exercise, unit, loopAt(routine, i), isNew(step.exerciseId))),
      ...(sectionOf(step) === WARMUP ? { warmup: true } : {}),
      ...noteOf(step.note),
      ...(others.length ? { others } : {}),
    };
  });
  return {
    id: routine.id,
    name: routine.name,
    lastDone: Date.parse(routine.lastDoneAt) || null,
    // The program it is next in, which its row says in place of when it was last done.
    // Which workout and week it is there goes with a run started from the row (programPlan.js#programWorkoutOf).
    ...(nextIn && String(nextIn.routineId) === String(routine.id)
      ? { nextIn: nextIn.name, programWorkoutId: nextIn.programWorkoutId, programWeek: nextIn.programWeek }
      : {}),
    // Started on the Watch, any of them is for one person. A family starts one together on a bigger screen.
    steps: timed ? [] : steps,
    play: timed ? watchPlay(routine, { personId: person.id, unit, exerciseOf: (id) => exercisesById[resolveExerciseId(id)] }) : null,
  };
}

/**
 * One person's part of the plan. `active` is their routine on this device ({ run, index, loggedSteps,
 * sets }), or null; `timed` the player's run when they are in it (watchTimed.js#watchTimedFor); `routines`
 * the ones they could start; `notes` their own words, by exercise; `playsTimed` whether this household has the timed player;
 * `peopleCount` how many people the plan is for; `nextIn` their program's next workout, { routineId, name: the program's,
 * programWorkoutId, programWeek }.
 */
// When a step was last swapped on this iPhone. No Watch reads it: it is here so that a swap which wins against the
// Watch's own, and leaves the steps exactly as they were, still makes a new plan. Without it nothing was sent, and the
// Watch kept the exercise it had swapped to (watchSim, 2026-12-30).
function swapsAsOf(swaps) {
  const at = Math.max(0, ...Object.values(swaps ?? {}).map((swap) => swap?.at ?? 0));
  return at > 0 ? { swapsAsOf: at } : {};
}

export function watchPerson({
  person, color, unit, active, timed = null, routines, history, session = null, entries = [], exercises = [],
  favorites = [], starters = [], notes = {}, playsTimed = false, peopleCount = 1, nextIn = null,
}) {
  const exercisesById = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const usable = routines.filter(runsOnWatch);
  const current = active?.run ? usable.find((r) => String(r.id) === String(active.run.routineId)) : null;
  const inPlayer = !!current && playsTimed && isTimedRoutine(current);
  const isNew = (exerciseId) => !lastKnownNumbers(history, exerciseId, session?.id ?? null).counted;
  const recent = recentExerciseIds(history).filter(known).map(resolveExerciseId);
  const liked = favorites.filter(known).map(resolveExerciseId);
  const shown = recent.slice(0, RECENT_SHOWN);
  const warming = new Set(usable.filter((r) => !isTimedRoutine(r)).flatMap((r) => r.exercises.filter((s) => sectionOf(s) === WARMUP).flatMap((s) => [s, ...othersOf(s)]).map((s) => resolveExerciseId(s.exerciseId))));
  const stepOf = new Map((current?.exercises ?? []).map((s) => [s.id, s]));
  // The sets that count at a step of the routine under way, as `active.sets` sends them, by either of their ids.
  const atSteps = current && !inPlayer ? (active.sets ?? []).filter((set) => countsAt(stepOf.get(set.stepId), set)) : [];
  const stepOfSet = new Map(atSteps.flatMap((set) => [[String(set.id), set.stepId], [String(resolveSetId(set.id)), set.stepId]]));
  const ids = [...usable.flatMap((r) => r.exercises.map((s) => resolveExerciseId(s.exerciseId))), ...usable.flatMap((r) => r.exercises.flatMap(othersOf)).map((o) => resolveExerciseId(o.exerciseId)), ...shown, ...liked];
  return {
    id: person.id,
    name: person.name,
    color,
    weightStep: Number(person.weightIncrement ?? 2.5),
    secondsStep: Number(person.durationIncrementSeconds ?? 5),
    rest: person.restTimerEnabled !== false,
    restTarget: resolveRestTargetSeconds({ person }),
    active: current && (!inPlayer || timed)
      ? { run: { ...active.run, routineId: current.id, ...programWorkoutOf(active.run) }, index: active.index, logged: active.loggedSteps, sets: (active.sets ?? []).filter((set) => countsAt(stepOf.get(set.stepId), set)).map(stepSet), swaps: true, ...swapsAsOf(active.swaps), timed: inPlayer ? timed : null }
      : null,
    workout: workoutNow(session, entries),
    // In the order the picker shows them.
    lists: [
      { title: 'Recent', ids: shown },
      { title: 'Favorites', ids: liked.filter((id) => !shown.includes(id)) },
      { title: 'Start with one of these', ids: shown.length || liked.length ? [] : starters.filter(known) },
    ].filter((list) => list.ids.length > 0),
    numbers: numbers({ history, liveSessionId: session?.id ?? null, entries, unit, ids, warming, stepOfSet, most: Math.min(EXERCISES_WITH_NUMBERS, Math.ceil(NUMBERS_IN_ALL / peopleCount)), notes: new Map(Object.entries(notes).map(([id, note]) => [Number(id), note])) }),
    routines: usable.map((r) => watchRoutine(r, { person, unit, exercisesById, playsTimed, isNew, nextIn })),
  };
}
