import { convertWeight } from './formulas';
import { isBodyweightLoad, loadTypeOf } from './exerciseLoad';
import { resultsFor } from './timedPlay';

// A timed routine's review (phase 5): what each person did at each step, ready to save as sets.
// Pure, so the screen, its tests and the save cannot disagree about what a row means.
//
// Where each number comes from (plan, Phase 5):
//   time     what actually happened: the countdown, or the time taken on an Until done step
//   weight   the person's own target, else their last weight on that exercise, else -- for a
//            bodyweight exercise -- 0, else NOT RECORDED (saved as 0 with weightNotRecorded, so it
//            counts as a set and a workout and ranks for nothing: formulas.js#ranksOnWeight)
//   reps     the person's own target, else their last reps, else NOT KNOWN: the review asks for them
//            (needsReps) and saves nothing until they are typed or the step is unticked. Never 0,
//            which is a real value -- a failed set (formatSet.js) -- and would also put a weight
//            lifted zero times on the records.
//   ticked   every step the person did; a skipped step (or one they were not there for) starts
//            unticked
//
// The person's edits ("Edit by person") live on the run itself, `run.review[personId][index]`, so
// they are written to the device with the run on every change (timedPlayPersistence) and an
// unsaved review keeps them until it is saved or discarded.

// The latest set a person logged on an exercise, from their History (newest first) -- for the
// weight and reps a step falls back to when they have no target. A set saved with its weight not
// recorded still knows its reps, so `forReps` keeps it (Duet run, Dec 8: a routine's second run
// asked again for the reps its first run saved); its 0 is never a weight to offer.
export function lastSetOn(history, exerciseId, { forReps = false } = {}) {
  for (const session of history ?? []) {
    const entry = session.entries?.find((e) => String(e.exerciseId) === String(exerciseId));
    const sets =
      entry?.sets?.filter((s) => (forReps || !s.weightNotRecorded) && s.durationSeconds == null) ?? [];
    if (sets.length > 0) return sets[sets.length - 1];
  }
  return null;
}

// One person's rows. `exerciseOf(id)` is the catalog row (tracking and load type); `historyOf`
// that person's flat History; `defaultUnit` the household's unit.
export function reviewRows(run, personId, { exerciseOf = () => null, history = [], defaultUnit = 'lb' } = {}) {
  const edits = run.review?.[personId] ?? {};
  return resultsFor(run, personId).map(({ index, step, result }) => {
    const exercise = exerciseOf(step.exerciseId);
    const timed = exercise?.trackingType === 'duration';
    const did = result != null && !result.skipped;
    const target = step.targets?.[personId] ?? null;
    const last = timed ? null : lastSetOn(history, step.exerciseId);
    const lastReps = timed ? null : lastSetOn(history, step.exerciseId, { forReps: true });
    const edit = edits[index] ?? {};

    let weight = null;
    let unit = defaultUnit;
    if (target?.weight != null) {
      weight = Number(target.weight);
      unit = target.unit || defaultUnit;
    } else if (last) {
      weight = convertWeight(Number(last.weight), last.unit || 'lb', defaultUnit);
    } else if (isBodyweightLoad(loadTypeOf(exercise)) || timed) {
      // A bodyweight exercise's 0 is real, and so is a hold's with nothing added.
      weight = 0;
    }
    if (edit.weight !== undefined) weight = edit.weight;

    const reps = edit.reps !== undefined ? edit.reps : (target?.reps ?? lastReps?.reps ?? null);
    // A step the person did not do has no time of its own; ticked anyway, a Countdown keeps its set
    // time and anything else its own measure alone.
    // An edited time wins (the review's Time field: a Countdown left running past the hold, Nate,
    // Dec 8); 0:00 on its wheel is null, which falls back to the step's set time below.
    const seconds = edit.seconds !== undefined ? edit.seconds : did ? result.seconds : null;
    return {
      index,
      stepId: step.stepId ?? null,
      exerciseId: step.exerciseId,
      exerciseName: step.exerciseName ?? exercise?.name ?? 'Exercise',
      timed,
      seconds,
      clockTimed: did ? !!result.clockTimed : false,
      endedAt: result?.endedAt ?? null,
      skipped: !did,
      saved: !!result?.set,
      ticked: edit.ticked !== undefined ? edit.ticked : did,
      weight,
      unit,
      reps: timed ? 0 : reps,
      fallbackSeconds: step.durationSeconds ?? null,
    };
  });
}

// A rep step the person did, with no reps anyone knows: the review asks for them before it saves.
export function needsReps(row) {
  return !row.timed && row.ticked && !row.saved && row.reps == null;
}

// What a row saves, or null when it saves nothing (unticked, already saved during the run, or its
// reps not known yet -- needsReps).
// A hold with no time of its own (a skipped step ticked) takes its step's set time, or 30 seconds;
// the server refuses a hold under 1 second, and a 4xx would discard the queued set.
export function rowSet(row) {
  if (!row.ticked || row.saved || needsReps(row)) return null;
  const known = row.weight != null && Number.isFinite(Number(row.weight));
  const set = {
    exerciseId: row.exerciseId,
    exerciseName: row.exerciseName,
    unit: row.unit,
    weight: known ? Number(row.weight) : 0,
    reps: row.timed ? 0 : Math.max(0, Math.round(Number(row.reps) || 0)),
    durationSeconds: row.timed ? Math.max(1, Math.round(row.seconds ?? row.fallbackSeconds ?? 30)) : null,
  };
  if (!row.timed && row.seconds != null) set.elapsedSeconds = row.seconds;
  if (row.timed && row.clockTimed) set.clockTimed = true;
  if (!known) set.weightNotRecorded = true;
  return set;
}

// The run keeps times as epoch ms; a set's clientLoggedAt is an ISO instant.
function isoOf(ms) {
  return ms == null ? null : new Date(ms).toISOString();
}

// The LOG_SET writes saving one person's review: live sets, in the routine run, at the time each
// step ended (clientLoggedAt), so History shows each at its real time and the server places them in
// the run's own workout however late the save (WorkoutSessionService#sessionForRoutineSet).
// The idempotency key is the run and the step, so a second save of the same review can never log a
// set twice.
export function reviewWrites(run, personId, rows) {
  const person = run.people.find((p) => String(p.personId) === String(personId));
  if (!person) return [];
  const writes = [];
  for (const row of rows) {
    const set = rowSet(row);
    if (!set) continue;
    const key = `review-${person.runKey}-${row.index}`;
    writes.push({
      mode: 'live',
      personId: person.personId,
      sessionId: null,
      ...set,
      tempId: `optimistic-${key}`,
      idempotencyKey: key,
      clientLoggedAt: isoOf(row.endedAt ?? run.endedAt ?? run.startedAt),
      routineRun: {
        key: person.runKey,
        routineId: run.routineId,
        routineName: run.routineName,
        startedAt: person.startedAt ?? isoOf(run.startedAt),
        groupKey: person.groupKey ?? null,
        stepId: row.stepId,
      },
    });
  }
  return writes;
}

// A set logged on the Log page during the run, for this step and person (LogTab): the review shows
// it as saved and never logs it again. A step not yet left keeps the mark when it is
// (timedPlay.js#recordStep carries `set` over).
export function markStepSaved(run, stepIndex, personId, set) {
  const forStep = run.results?.[stepIndex] ?? {};
  return {
    ...run,
    results: { ...run.results, [stepIndex]: { ...forStep, [personId]: { ...(forStep[personId] ?? {}), set } } },
  };
}

// One edit to one row, as a new run (TimedPlayContext's replace).
export function editRow(run, personId, index, change) {
  const forPerson = run.review?.[personId] ?? {};
  return {
    ...run,
    review: { ...(run.review ?? {}), [personId]: { ...forPerson, [index]: { ...(forPerson[index] ?? {}), ...change } } },
  };
}

// "3 of 5 done · 1 skipped" for the routine's end sheet, counted on what was saved.
export function savedSummary(rows) {
  const done = rows.filter((r) => r.ticked || r.saved).length;
  const skipped = rows.length - done;
  return { done, total: rows.length, skipped };
}
