import { isBodyweightLoad, loadTypeOf } from './exerciseLoad';
import { formatRestTime } from './datetime';
import { convertWeight } from './formulas';
import { programWorkoutOf } from './programPlan';
import { count } from './programWords';
import { asInstead, doingAt, noteFor, swapSteps } from './stepAlternatives';
import { countsSetsIn } from './timedPlay';
import { WARMUP, sectionOf } from './timedSteps';

// A timed routine's review (phase 5, reworked from the review hand-off, Dec 11): what each person did
// at each step, ready to save as sets. Pure, so the screen, its tests and the save cannot disagree
// about what a line means.
//
// ROWS and LINES. The player expands a routine's rounds at Start (playSteps.js), so `run.steps` holds
// one step per round, each with its own result. A ROW is one of those (one round of one exercise, for
// one person) and saves as one set. A LINE is what the review shows: one exercise, its rounds together
// ("35 lb × 12, 12, 10"), grouped by the step's place in the routine (`baseIndex`).
//
// Where each number starts (plan, Phase 5; never the last set since Nate, Dec 11):
//   time     what actually happened: the countdown's full time, or the time taken on an Until done step
//   weight   the person's own target in the household's unit, else -- for a bodyweight exercise or a hold -- 0, else UNKNOWN
//   reps     the person's own target, else UNKNOWN
//   ticked   every round the person did; a skipped one (or one they were not there for) starts off
//
// An unknown number is MARKED, never required (Nate, Dec 11: "I don't want to require it to be able to
// record their routine/workout"): the line shows an empty box ("?" in its text) until someone types it, and a round left
// that way saves as done with the number not recorded -- weight 0 + weightNotRecorded, reps 0 +
// repsNotRecorded (V145, V148) -- so it counts as a set and a workout and ranks for nothing
// (formulas.js#ranksOnValue). Never a plain 0: 0 reps is a failed set and 0 lb is bodyweight.
//
// The person's edits live on the run itself, `run.review[personId][index]` per round, so they are
// written to the device with the run on every change (timedPlayPersistence) and an unsaved review
// keeps them until it is saved or discarded. A line's "different weight each round" switch is
// `run.review[personId]['line-<key>']`.

// One person's rows, one per round of every step, in routine order. `exerciseOf(id)` is the catalog
// row (tracking and load type); `defaultUnit` the household's. Weight and reps come ONLY from the
// person's own targets in the routine (Nate, Dec 11, after TestFlight: filling them from the last
// set did more harm than good). With no target they are unknown unless typed in the sheet.
// Steps the person was not there for are included, turned off, so a line shows every round ("–").
export function reviewRows(run, personId, { exerciseOf = () => null, defaultUnit = 'lb' } = {}) {
  const edits = run.review?.[personId] ?? {};
  const doing = (run.steps ?? []).map((_, index) => doingAt(run, index, personId));
  // One line per exercise at a step: two rounds of push-ups and one of knee push-ups are two lines.
  const keyOf = (step, index) => {
    const base = step.baseIndex ?? index;
    return doing[index].insteadOf == null ? base : `${base}:${doing[index].exerciseId}`;
  };
  return (run.steps ?? []).map((step, index) => {
    const result = run.results?.[index]?.[personId] ?? null;
    const { exerciseId, exerciseName, trackingType, target, insteadOf } = doing[index];
    const exercise = exerciseOf(exerciseId);
    const timed = (exercise?.trackingType ?? trackingType) === 'duration';
    const bodyweight = isBodyweightLoad(loadTypeOf(exercise));
    const did = result != null && !result.skipped;
    const edit = edits[index] ?? {};

    let weight = null;
    // A target of 0 on an exercise that takes a weight is no weight at all, so it is asked for like a
    // missing one rather than saved as bodyweight (Duet, Dec 11: a 0 lb x 0 bench target saved "BW x —").
    if (target?.weight != null && (Number(target.weight) > 0 || bodyweight || timed)) {
      // In the household's unit now, as Log opens a target: one kept in pounds by a household that has since moved
      // to kilos was saved as that many kilos (found testing 2.6).
      weight = convertWeight(Number(target.weight), target.unit || defaultUnit, defaultUnit);
    } else if (bodyweight || timed) {
      // A bodyweight exercise's 0 is real, and so is a hold's with nothing added.
      weight = 0;
    }
    if (edit.weight !== undefined) weight = edit.weight;

    // A target of 0 reps is none (the same reading: nobody aims for zero), so it is asked for.
    const reps = edit.reps !== undefined ? edit.reps : target?.reps > 0 ? target.reps : null;
    // A round the person did not do has no time of its own; turned on anyway, a Countdown keeps its set
    // time and anything else its own measure alone. An edited time wins (the sheet's Time: a Countdown
    // left running past the hold, Nate, Dec 8); 0:00 on its wheel is null, which falls back to the
    // step's set time.
    const seconds = edit.seconds !== undefined ? edit.seconds : did ? result.seconds : null;
    return {
      index,
      key: keyOf(step, index),
      base: step.baseIndex ?? index,
      writtenId: step.exerciseId, // the routine's own exercise here, whatever was done instead
      round: step.round ?? null,
      section: sectionOf(step),
      circuit: step.circuit ?? null,
      // Whether its rounds are sets, in words (playText.js#roundWord).
      sets: countsSetsIn(run, step.circuit),
      stepId: step.stepId ?? null,
      countdown: step.stepMode === 'countdown',
      exerciseId,
      exerciseName: exerciseName ?? exercise?.name ?? 'Exercise',
      insteadOf,
      note: noteFor(step, exerciseId)?.trim() || null,
      timed,
      bodyweight,
      // A hold shows a weight only when the person's target for it has some (the hand-off).
      showsWeight: !timed || Number(target?.weight) > 0,
      seconds,
      clockTimed: did ? !!result.clockTimed : false,
      endedAt: result?.endedAt ?? null,
      skipped: !did,
      saved: !!result?.set,
      savedSet: result?.set ?? null,
      ticked: edit.ticked !== undefined ? edit.ticked : did,
      weight,
      unit: defaultUnit,
      reps: timed ? 0 : reps,
      fallbackSeconds: step.durationSeconds ?? null,
    };
  });
}

// One person's lines: each exercise with its rounds, in routine order.
export function reviewLines(rows) {
  const lines = [];
  const byKey = new Map();
  for (const row of rows) {
    let line = byKey.get(row.key);
    if (!line) {
      line = {
        key: row.key,
        base: row.base,
        writtenId: row.writtenId,
        stepId: row.stepId,
        insteadOf: row.insteadOf,
        section: row.section,
        circuit: row.circuit,
        sets: row.sets,
        exerciseId: row.exerciseId,
        exerciseName: row.exerciseName,
        note: row.note,
        timed: row.timed,
        bodyweight: row.bodyweight,
        showsWeight: row.showsWeight,
        rounds: [],
      };
      byKey.set(row.key, line);
      lines.push(line);
    }
    line.rounds.push(row);
  }
  return lines;
}

// A round that is on, not saved yet, and has a number nobody knows: the line's blank. A weight
// is wanted only where one is expected (never at bodyweight, never on a hold).
export function needsReps(row) {
  return !row.timed && row.ticked && !row.saved && row.reps == null;
}

export function needsWeight(row) {
  return !row.timed && !row.bodyweight && row.ticked && !row.saved && row.weight == null;
}

export function needsNumbers(row) {
  return needsReps(row) || needsWeight(row);
}

// Whether a line is waiting on a number: a weight nobody knows, or a round with nothing to show at all. Reps
// alone don't ask when the timer kept the round's time: it is done, with what it knows (Nate, 2026-12-29: 24
// empty boxes at the end of a family's routine whose every round had its time).
export function lineNeeds(line) {
  return line.rounds.some((row) => needsWeight(row) || (needsReps(row) && !(row.seconds > 0)));
}

// A line with nothing missing but reps somebody may have counted: offered, never counted as missing.
export function lineTakesReps(line) {
  return !lineNeeds(line) && line.rounds.some(needsReps);
}

// Whether somebody's own count is in it: the finish then stops asking as if nothing were (TimedFinish.jsx).
export function repsLogged(line) {
  return line.rounds.some((row) => !row.timed && row.ticked && row.reps > 0);
}

// "reps", "weight", or "weight and reps": what a line still wants, for its spoken label.
export function askText(rows) {
  const reps = rows.some(needsReps);
  const weight = rows.some(needsWeight);
  if (reps && weight) return 'weight and reps';
  return reps ? 'reps' : weight ? 'weight' : '';
}

const DASH = '–';

function numberText(value) {
  return value == null ? '?' : String(value);
}

// Beside rounds with weight added, a bodyweight round says so rather than "0".
function weightText(value, bodyweight) {
  return bodyweight && value != null && Number(value) === 0 ? 'BW' : numberText(value);
}

function withWeight(row, unit) {
  const weight = weightText(shownWeight(row), row.bodyweight);
  return weight === 'BW' ? weight : `${weight} ${unit}`;
}

function holdSeconds(row) {
  if (row.saved && row.savedSet?.durationSeconds != null) return row.savedSet.durationSeconds;
  return Math.max(1, Math.round(row.seconds ?? row.fallbackSeconds ?? 30));
}

// The values a round shows: what was saved during the workout where the device knows it, else what
// this review will save.
export function shownWeight(row) {
  return row.saved && row.savedSet?.weight != null ? Number(row.savedSet.weight) : row.weight;
}

export function shownReps(row) {
  return row.saved && row.savedSet?.reps != null ? row.savedSet.reps : row.reps;
}

export function shownSeconds(row) {
  return holdSeconds(row);
}

// A line's values on one line of text, the builder's way (the hand-off, "Match all three"):
//   "35 lb × 12, 12, 10"    one weight
//   "15, 15, 15 reps"       at bodyweight (nothing added)
//   "0:20, 0:20, 0:15"      a hold
//   "25×10, 20×10, 20×8 lb" the weight changes ("BW×15, 5×10 lb" at bodyweight, then with some added)
//   "0:30, 0:30"            reps nobody counted, the timer's time instead ("35 lb · 0:30, 0:30" with a weight)
// A round that won't be saved is "–", a number nobody knows "?", and a line with every round off is
// "Skipped". `state` is 'off', 'need', 'reps' (they can be added) or ''.
export function lineText(line) {
  const on = (row) => row.ticked || row.saved;
  const rounds = line.rounds;
  if (!rounds.some(on)) return { text: 'Skipped', state: 'off' };
  const state = lineNeeds(line) ? 'need' : '';
  const weights = [...new Set(rounds.filter(on).map(shownWeight))];
  const unit = rounds[0].unit;
  if (line.timed) {
    const times = rounds.map((r) => (on(r) ? formatRestTime(holdSeconds(r)) : DASH)).join(', ');
    if (weights.length === 1 && Number(weights[0]) > 0) return { text: `${weights[0]} ${unit} × ${times}`, state };
    return { text: times, state };
  }
  if (lineTakesReps(line)) {
    const did = (r) => (shownReps(r) == null ? formatRestTime(Math.max(1, Math.round(r.seconds))) : count(shownReps(r), 'rep'));
    const [w] = weights;
    if (weights.length > 1) {
      return { text: rounds.map((r) => (on(r) ? `${withWeight(r, unit)} · ${did(r)}` : DASH)).join(', '), state: 'reps' };
    }
    const text = rounds.map((r) => (on(r) ? did(r) : DASH)).join(', ');
    return { text: Number(w) > 0 ? `${w} ${unit} · ${text}` : text, state: 'reps' };
  }
  const reps = rounds.map((r) => (on(r) ? numberText(shownReps(r)) : DASH)).join(', ');
  if (weights.length === 1) {
    const [w] = weights;
    if (w != null && Number(w) === 0 && line.bodyweight) return { text: count(reps, 'rep'), state };
    return { text: `${numberText(w)} ${unit} × ${reps}`, state };
  }
  const each = rounds
    .map((r) => (on(r) ? `${weightText(shownWeight(r), line.bodyweight)}×${numberText(shownReps(r))}` : DASH))
    .join(', ');
  return { text: `${each} ${unit}`, state };
}

// What a round saves, or null when it saves nothing (turned off, or already saved during the run).
// A number nobody knows saves as not recorded (above). A hold with no time of its own (a skipped round
// turned on) takes its step's set time, or 30 seconds; the server refuses a hold under 1 second, and a
// 4xx would discard the queued set.
export function rowSet(row) {
  if (!row.ticked || row.saved) return null;
  const weightKnown = row.weight != null && Number.isFinite(Number(row.weight));
  const repsKnown = row.timed || (row.reps != null && Number.isFinite(Number(row.reps)));
  const set = {
    exerciseId: row.exerciseId,
    exerciseName: row.exerciseName,
    unit: row.unit,
    weight: weightKnown ? Number(row.weight) : 0,
    reps: row.timed || !repsKnown ? 0 : Math.max(0, Math.round(Number(row.reps))),
    durationSeconds: row.timed ? holdSeconds(row) : null,
  };
  if (!row.timed && row.seconds != null) set.elapsedSeconds = row.seconds;
  if (row.timed && row.clockTimed) set.clockTimed = true;
  if (!weightKnown) set.weightNotRecorded = true;
  if (!repsKnown) set.repsNotRecorded = true;
  if (row.section === WARMUP) set.warmup = true;
  return set;
}

// The run keeps times as epoch ms; a set's clientLoggedAt is an ISO instant.
function isoOf(ms) {
  return ms == null ? null : new Date(ms).toISOString();
}

// The LOG_SET writes saving one person's review, one per round: live sets, in the routine run, at the
// time each round ended (clientLoggedAt), so History shows each at its real time and the server places
// them in the run's own workout however late the save (WorkoutSessionService#sessionForRoutineSet).
// The idempotency key is the run and the round's own step (`index` is already per round: the player
// expands rounds into steps), so a second save of the same review can never log a set twice.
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
      // Where it was done, not where it is saved: a review can wait days on the device.
      ...(person.timeZone ? { timeZone: person.timeZone } : {}),
      routineRun: {
        key: person.runKey,
        routineId: run.routineId,
        routineName: run.routineName,
        startedAt: person.startedAt ?? isoOf(run.startedAt),
        groupKey: person.groupKey ?? null,
        ...programWorkoutOf(person),
        stepId: row.stepId,
      },
    });
  }
  return writes;
}

// A set logged on the Log page during the run, for this step and person (LogTab): the review shows
// it as saved and never logs it again. `set` carries the set's tempId and (from the review hand-off
// on) its weight, reps and time, so the sheet can show what was saved. A step not yet left keeps the
// mark when it is (timedPlay.js#recordStep carries `set` over).
export function markStepSaved(run, stepIndex, personId, set) {
  const forStep = run.results?.[stepIndex] ?? {};
  return {
    ...run,
    results: { ...run.results, [stepIndex]: { ...forStep, [personId]: { ...(forStep[personId] ?? {}), set } } },
  };
}

// One edit to one round, as a new run (TimedPlayContext's replace).
export function editRow(run, personId, index, change) {
  return editRows(run, personId, [index], change);
}

// The same edit to several rounds at once (a line's "every round" weight, "Don't save any rounds").
export function editRows(run, personId, indexes, change) {
  const forPerson = { ...(run.review?.[personId] ?? {}) };
  for (const index of indexes) forPerson[index] = { ...(forPerson[index] ?? {}), ...change };
  return { ...run, review: { ...(run.review ?? {}), [personId]: forPerson } };
}

// "What did Sam do?": these rounds were another exercise. A number typed for the one before was for that
// one, so it goes; the rounds that are on stay on. A round that already was this exercise keeps its
// numbers (Done with only "Keep for next time" turned on).
export function swapRounds(run, personId, indexes, instead) {
  const forPerson = { ...(run.review?.[personId] ?? {}) };
  for (const index of indexes) {
    if (String(doingAt(run, index, personId)?.exerciseId) === String(instead.exerciseId)) continue;
    const { ticked } = forPerson[index] ?? {};
    if (ticked === undefined) delete forPerson[index];
    else forPerson[index] = { ticked };
  }
  return swapSteps({ ...run, review: { ...(run.review ?? {}), [personId]: forPerson } }, personId, indexes, instead);
}

// "Keep for next time": the exercise this person does at a step from now on, sent when the review is saved
// (null: not kept). Discarding the routine keeps nothing.
export function keepInstead(run, personId, stepId, instead) {
  const { [stepId]: _before, ...rest } = run.keep?.[personId] ?? {};
  return { ...run, keep: { ...(run.keep ?? {}), [personId]: instead ? { ...rest, [stepId]: asInstead(instead) } : rest } };
}

// A line's own setting (its weight split by round), kept beside its rounds' edits.
export function editLine(run, personId, key, change) {
  const forPerson = run.review?.[personId] ?? {};
  const id = `line-${key}`;
  return {
    ...run,
    review: { ...(run.review ?? {}), [personId]: { ...forPerson, [id]: { ...(forPerson[id] ?? {}), ...change } } },
  };
}

// The review sheet's switch. Off, the first round's weight is every round's, and the ones it replaced are
// parked in the line's setting, so going back on restores them; typing the one weight drops them
// (setEveryWeight). Rounds saved during the workout are never touched.
export function splitWeight(run, personId, line, split) {
  const open = line.rounds.filter((r) => !r.saved);
  if (split) {
    const parked = run.review?.[personId]?.[`line-${line.key}`]?.weights ?? {};
    const back = open.reduce((r, row) => (row.index in parked ? editRow(r, personId, row.index, { weight: parked[row.index] }) : r), run);
    return editLine(back, personId, line.key, { split: true, weights: null });
  }
  const weights = Object.fromEntries(open.map((r) => [r.index, r.weight]));
  const same = editRows(run, personId, open.map((r) => r.index), { weight: open[0]?.weight ?? null });
  return editLine(same, personId, line.key, { split: false, weights });
}

// The one weight, typed for every round.
export function setEveryWeight(run, personId, line, weight) {
  const indexes = line.rounds.filter((r) => !r.saved).map((r) => r.index);
  const next = editRows(run, personId, indexes, { weight });
  return run.review?.[personId]?.[`line-${line.key}`] ? editLine(next, personId, line.key, { weights: null }) : next;
}

// Whether a line shows a weight per round: chosen in the sheet, or because its rounds already differ.
export function splitsWeight(run, personId, line) {
  if (line.timed || line.rounds.length < 2) return false;
  const setting = run.review?.[personId]?.[`line-${line.key}`] ?? {};
  if (setting.split !== undefined) return setting.split;
  return new Set(line.rounds.filter((r) => !r.saved).map((r) => r.weight)).size > 1;
}

// How many of the routine's exercises are in these lines, each once however many steps it has: the card's
// count (routineCard.js#exerciseCount). A step two exercises were done at is one of them.
export function exercisesIn(lines) {
  return new Set(lines.map((line) => line.writtenId)).size;
}

// "3 of 5 done · 1 skipped" for the routine's end sheet, counted on the routine's STEPS, so a skipped one
// shows even when its exercise was done at another step. A step is done when any round of it is saved.
export function savedSummary(lines) {
  const steps = new Set(lines.map((line) => line.base));
  const done = doneSteps(lines).size;
  return { done, total: steps.size, skipped: steps.size - done };
}

// The steps with a round of anything saved, by place in the routine: a step two exercises were done at is
// one step, done.
export function doneSteps(lines) {
  return new Set(doneLines(lines).map((line) => line.base));
}

export function doneLines(lines) {
  return lines.filter((line) => line.rounds.some((r) => r.ticked || r.saved));
}

// How many sets a Save writes for one person's lines.
export function setsToSave(lines) {
  return roundsToSave(lines).length;
}

// The same as people count them, as everywhere else: a warm-up isn't one of the sets. "7 sets and 1 warm-up".
export function setsToSaveText(lines) {
  const rounds = roundsToSave(lines);
  const warmups = rounds.filter((r) => r.section === WARMUP).length;
  const sets = rounds.length - warmups;
  return [sets > 0 && plural(sets, 'set', 'sets'), warmups > 0 && plural(warmups, 'warm-up', 'warm-ups')].filter(Boolean).join(' and ');
}

const roundsToSave = (lines) => lines.flatMap((line) => line.rounds.filter((r) => r.ticked && !r.saved));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
