import { formatRestTime } from './datetime';
import { hasDistance } from './distance';
import { convertWeight, displayWeight, isAssisted, ranksOnValue, weightLb } from './formulas';
import { exerciseImageSrc } from './exerciseImage';
import { formatDecimal } from './formatSet';
import { ENTRY, DONE, planOf } from './programPlan';

// What a program has done for somebody: what finishing it came to, for the page after its last workout, and what
// went up since its first week, on its page and on Trends. Read off the History this device
// holds, so it says the same with no signal. Whatever History can't vouch for is left out, never guessed.

const HOUR_MS = 60 * 60 * 1000;
const SAME_WORKOUT_MS = 12 * HOUR_MS;
const MAX_LIFTS = 3;

// The program as it stands once `run` counts, or null when the run isn't one of its workouts. The queued entry
// carries the run's key, so it is the same answer before and after it is recorded (lib/programEntries.js).
export function planAfter(program, run, now = new Date()) {
  if (!program?.mine || !run?.program) return null;
  const { lap, week, workoutId } = run.program;
  const entries = program.mine.entries.some((e) => e.key === run.key)
    ? program.mine.entries
    : [
        ...program.mine.entries,
        { key: run.key, kind: ENTRY.DONE, lap, week, workoutId, routineName: run.routineName ?? null, happenedAt: now.toISOString() },
      ];
  return planOf({ ...program, mine: { ...program.mine, entries } });
}

// Every finished workout of the program, oldest first, with the sets done in it (`time`, routineTrends.js) where
// History has them. One marked done somewhere else has none. In this order:
//   1. A run started from this program, by when it was recorded.
//   2. One since moved to another day in History (`moved`), by the week its run was started from, which History keeps.
//   3. One that names no program, done that day.
// ⚠️ The week a run keeps is the number it had THEN: taking a week out or moving one changes the numbers and not the
// run, so it only ever breaks a tie. What was done in a removed week claims its own run first, or the week that now
// has its number would show those sets (2.7's end user test, PRG-F1 and NUM-F2).
// `withRemoved`: also what was done in workouts the program no longer has, which still counts.
function timesOf(plan, routines, { withRemoved = false } = {}) {
  const used = new Set();
  const times = [...routines.values()].flatMap(({ routineId, name, times: all }) => all.map((time) => ({ routineId, name, time })));
  const fromHere = ({ program }) => program != null && program.id === plan.programId;
  const pick = (slot, fits, order) => {
    const found = times
      .filter(({ routineId, name, time }) => !used.has(time) && (routineId === slot.workout?.routineId || name === slot.entry.routineName) && fits(time))
      .sort((a, b) => order(a.time) - order(b.time))[0]?.time ?? null;
    if (found) used.add(found);
    return found;
  };
  const thatDay = ({ slot, at }, fits) => {
    const before = (time) => at - Date.parse(time.startedAt);
    const otherWeek = (time) => (fromHere(time) && time.program.week != null && time.program.week !== slot.weekNumber ? SAME_WORKOUT_MS : 0);
    return pick(slot, (time) => before(time) >= 0 && before(time) <= SAME_WORKOUT_MS && fits(time), (time) => before(time) + otherWeek(time));
  };
  const done = [...plan.weeks.flatMap((w) => w.slots).filter((s) => s.state === DONE), ...(plan.removed ?? []).map((entry) => ({ entry }))]
    .map((slot) => ({ slot, at: Date.parse(slot.entry.happenedAt) }))
    .sort((a, b) => a.at - b.at)
    .map((d) => ({ ...d, time: thatDay(d, fromHere) }));

  // What each week was called when its workouts were done, as far as those found say.
  const then = new Map(done.filter((d) => d.slot.workout && d.time?.program.week != null).map((d) => [d.slot.weekNumber, d.time.program.week]));
  const calledThen = (week) => then.get(week) ?? ([...then.values()].includes(week) ? null : week);
  return done
    .map((d) => {
      if (d.time || !d.slot.workout) return d;
      const week = calledThen(d.slot.weekNumber);
      const time = week && pick(d.slot, (t) => fromHere(t) && t.program.week === week, (t) => Math.abs(d.at - Date.parse(t.startedAt)));
      return time ? { ...d, time, moved: true } : { ...d, time: thatDay(d, (t) => t.program == null) };
    })
    .filter((d) => withRemoved || d.slot.workout);
}

// When the workouts moved to another day are now, by the key of what was recorded: the page says that day.
export function movedTo(plan, routines) {
  return new Map(timesOf(plan, routines ?? new Map()).filter((d) => d.moved).map((d) => [d.slot.entry.key, d.time.startedAt]));
}

// The sets done in one finished workout of it: its `time`, or null where History has none.
export function timeOfSlot(plan, routines, slot) {
  return timesOf(plan, routines).find((d) => d.slot.workout.id === slot.workout.id && d.slot.lap === slot.lap)?.time ?? null;
}

function heaviest(entry) {
  return entry.sets
    .filter((s) => ranksOnValue(s) && !isAssisted(s) && Number(s.weight) > 0)
    .reduce((best, s) => (!best || weightLb(s) > weightLb(best) ? s : best), null);
}

// The exercises that got heavier from the first time to the last, the biggest step first.
function liftsOf(times) {
  const lifts = new Map();
  for (const time of times) {
    for (const entry of time.entries) {
      const set = heaviest(entry);
      if (!set) continue;
      const lift = lifts.get(entry.exerciseId);
      if (lift) Object.assign(lift, { name: entry.exerciseName, last: set });
      else lifts.set(entry.exerciseId, { exerciseId: entry.exerciseId, name: entry.exerciseName, first: set, last: set });
    }
  }
  return [...lifts.values()]
    .map((l) => ({ ...l, step: weightLb(l.last) / weightLb(l.first) }))
    .filter((l) => l.step > 1)
    .sort((a, b) => b.step - a.step)
    .slice(0, MAX_LIFTS)
    .map(({ exerciseId, name, first, last }) => {
      const unit = last.unit || 'lb';
      return { exerciseId, name, from: Number(convertWeight(first.weight, first.unit || 'lb', unit)), to: Number(last.weight), unit };
    });
}

// The best set of one exercise that day, by weight, then reps; by reps or time where there is no weight. Help from a
// machine, how far a run went and a hold the routine's own clock ended are left out: more of those isn't better.
function bestOf(entry) {
  let best = null;
  for (const set of entry.sets) {
    if (!ranksOnValue(set) || isAssisted(set) || hasDistance(set) || set.clockTimed) continue;
    const lb = weightLb(set);
    const held = set.durationSeconds ?? 0;
    const kind = lb > 0 ? 'weight' : held > 0 ? 'time' : 'reps';
    const value = { weight: lb, time: held, reps: set.reps }[kind];
    const then = kind === 'weight' ? held || set.reps : 0;
    if (!best || value > best.value || (value === best.value && then > best.then)) best = { kind, value, then, held };
  }
  return best;
}

// "25 → 40 lb", "25 lb, 8 → 12 reps", "10 → 14 reps", or "25 lb, the same".
function progressText(first, best, unit) {
  const said = (b) => (b.kind === 'weight' ? formatDecimal(displayWeight(b.value, unit)) : b.kind === 'time' ? formatRestTime(b.value) : formatDecimal(b.value));
  const after = { weight: ` ${unit}`, reps: ' reps', time: '' }[first.kind];
  if (best.value > first.value) return `${said(first)} → ${said(best)}${after}`;
  if (best.then <= first.then) return `${said(first)}${after}, the same`;
  return `${said(first)}${after}, ${first.held ? `${formatRestTime(first.then)} → ${formatRestTime(best.then)}` : `${first.then} → ${best.then} reps`}`;
}

/**
 * Each exercise done in the program more than once: its best set the first time, and the best since, so an easy week
 * never looks worse. `week` is the week they began at. The biggest step first, weights before reps and time.
 * @returns {{ week: number|null, up: number, rows: Array<{ exerciseId, name, up, text, series }> }}
 */
export function sinceTheStart(plan, routines, unit) {
  const done = timesOf(plan, routines ?? new Map()).filter((d) => d.time);
  const lifts = new Map();
  for (const { time } of done) {
    for (const entry of time.entries) {
      const day = bestOf(entry);
      const lift = lifts.get(entry.exerciseId);
      if (!day || (lift && lift.first.kind !== day.kind)) continue;
      if (!lift) {
        lifts.set(entry.exerciseId, { exerciseId: entry.exerciseId, name: entry.exerciseName, first: day, best: day, series: [day.value] });
        continue;
      }
      lift.name = entry.exerciseName;
      lift.series.push(day.value);
      if (day.value > lift.best.value || (day.value === lift.best.value && day.then > lift.best.then)) lift.best = day;
    }
  }
  const rows = [...lifts.values()]
    .filter((l) => l.series.length > 1)
    .map(({ first, best, ...l }) => ({
      ...l,
      up: best.value > first.value || best.then > first.then,
      text: progressText(first, best, unit),
      weighted: first.kind === 'weight',
      step: best.value / first.value,
    }))
    .sort((a, b) => b.up - a.up || b.weighted - a.weighted || b.step - a.step)
    .map(({ weighted: _w, step: _s, ...row }) => row);
  return { week: done[0]?.slot.weekNumber ?? null, up: rows.filter((r) => r.up).length, rows };
}

// `routines`: routineTrends.js#routinesDone, or null while History isn't here. `seconds` only when every workout
// has one: a sum with some missing would read as the whole. `weeks` are the program's own, as its page counts them.
export function programResult(plan, routines) {
  const done = timesOf(plan, routines ?? new Map(), { withRemoved: true });
  const timed = done.map((d) => d.time).filter(Boolean);
  const measured = timed.length === done.length && timed.every((t) => t.seconds > 0);
  return {
    workouts: plan.done,
    weeks: Math.max(1, weeksDone(plan).length),
    seconds: measured ? timed.reduce((sum, t) => sum + t.seconds, 0) : null,
    lifts: liftsOf(done.filter((d) => d.slot.workout && d.time).map((d) => d.time)),
  };
}

const weeksDone = (plan) => plan.weeks.filter((w) => w.done > 0);

// The weeks somebody did, in at most MAX_PILES boxes for the moment they finish (programFinishMotion.js): a box a week,
// or a few weeks to a box in a long program. `stepsOf(slot)`: its routine's exercises, for the drawings on it.
const MAX_PILES = 4;
const DRAWINGS = 3;

export function weekPiles(plan, stepsOf) {
  const weeks = weeksDone(plan);
  const boxes = Math.min(MAX_PILES, weeks.length);
  return Array.from({ length: boxes }, (_, i) => {
    const held = weeks.slice(Math.round((i * weeks.length) / boxes), Math.round(((i + 1) * weeks.length) / boxes));
    const pictures = [...new Set(held.flatMap((w) => w.slots).filter((s) => s.state === DONE).flatMap(stepsOf).map(exerciseImageSrc).filter(Boolean))];
    return { from: held[0].number, to: held[held.length - 1].number, pictures: pictures.slice(0, DRAWINGS) };
  });
}
