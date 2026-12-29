import { convertWeight, isAssisted, ranksOnValue, weightLb } from './formulas';
import { ENTRY, DONE, planOf } from './programPlan';

// What finishing a program came to, for the card that ends its last workout. Read off the History this device
// holds, so it says the same with no signal. Whatever History can't vouch for is left out, never guessed.

const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;
const SAME_WORKOUT_MS = 12 * HOUR_MS;
const MAX_LIFTS = 3;

// The program as it stands once `run` counts, or null when this run doesn't finish it. The queued entry carries the
// run's key, so it is the same answer before and after it is recorded (lib/programEntries.js).
export function finishedBy(program, run, now = new Date()) {
  if (!program?.mine || !run?.program) return null;
  const { lap, week, workoutId } = run.program;
  const entries = program.mine.entries.some((e) => e.key === run.key)
    ? program.mine.entries
    : [
        ...program.mine.entries,
        { key: run.key, kind: ENTRY.DONE, lap, week, workoutId, routineName: run.routineName ?? null, happenedAt: now.toISOString() },
      ];
  const plan = planOf({ ...program, mine: { ...program.mine, entries } });
  return plan.finished ? plan : null;
}

// Every finished workout of the program, oldest first, with the sets done in it (`time`, routineTrends.js) where
// History has them. One marked done somewhere else has none.
function timesOf(plan, routines) {
  const used = new Set();
  const times = [...routines.values()].flatMap(({ routineId, name, times: all }) => all.map((time) => ({ routineId, name, time })));
  return plan.weeks
    .flatMap((w) => w.slots)
    .filter((s) => s.state === DONE)
    .map((slot) => ({ slot, at: Date.parse(slot.entry.happenedAt) }))
    .sort((a, b) => a.at - b.at)
    .map(({ slot, at }) => {
      const found = times
        .filter(({ routineId, name, time }) => {
          const before = at - Date.parse(time.startedAt);
          return (
            !used.has(time) && before >= 0 && before <= SAME_WORKOUT_MS &&
            (routineId === slot.workout.routineId || name === slot.entry.routineName)
          );
        })
        .sort((a, b) => Date.parse(b.time.startedAt) - Date.parse(a.time.startedAt))[0]?.time ?? null;
      used.add(found);
      return { at, time: found };
    });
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

// `routines`: routineTrends.js#routinesDone, or null while History isn't here. `seconds` only when every workout
// has one: a sum with some missing would read as the whole.
export function programResult(plan, routines, now = Date.now()) {
  const done = timesOf(plan, routines ?? new Map());
  const times = done.map((d) => d.time).filter(Boolean);
  const measured = times.length === done.length && times.every((t) => t.seconds > 0);
  return {
    workouts: plan.done,
    weeks: Math.max(1, Math.ceil((now - Math.min(now, ...done.map((d) => d.at))) / WEEK_MS)),
    seconds: measured ? times.reduce((sum, t) => sum + t.seconds, 0) : null,
    lifts: liftsOf(times),
  };
}
