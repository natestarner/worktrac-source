// Every number the PRs board and Trends show, worked out a second time: slowly, in whole numbers,
// straight from the written rules (docs/architecture/trends.md, data-model-reference.md "Distance").
//
// ⚠️ It must never import the app's own calculations. Its worth is that a mistake made in
// statsFromHistory.js AND copied into StatsService (or the other way round) still disagrees with this.
// No digests, no memo, no early exits: list every set, filter, sort, take the first.
//
// Read by calculations.test.js, which holds the server's answers and the app's to it.

// ── weights, in ten-millionths of a pound ─────────────────────────────────────────────────────

const POUND = 10_000_000n;
const POUNDS_IN_A_KILO = 22_046_200n;

const hundredths = (n) => BigInt(Math.round(Number(n ?? 0) * 100));
const pounds = (amountInHundredths, unit) => (amountInHundredths * (unit === 'kg' ? POUNDS_IN_A_KILO : POUND)) / 100n;

// n/d to one decimal, halves up.
const toTenth = (n, d) => Number((n * 20n + d) / (d * 2n)) / 10;
const asPounds = (n) => toTenth(n, POUND);

const isHold = (s) => s.durationSeconds != null;
const weightOf = (s) => pounds(hundredths(s.weight), s.unit);

// On an assisted machine the number is help: weight taken off the person, not lifted.
const helped = (s) => s.assisted === true;
const lifted = (s) => (helped(s) ? 0n : weightOf(s));

// Epley, in the unit the set was logged in, to one decimal. A single is itself; reps past 12 add nothing.
export function plainEst1rm(s) {
  const reps = s.reps <= 1 ? 0 : Math.min(s.reps, 12);
  return toTenth(hundredths(s.weight) * BigInt(30 + reps), 3000n);
}

// What a set is ranked by: seconds held, the least help, reps at bodyweight, else the estimate in pounds.
function scoreOf(s) {
  if (helped(s)) return -weightOf(s);
  if (isHold(s)) return BigInt(s.durationSeconds) * POUND;
  if (Number(s.weight) === 0) return BigInt(s.reps) * POUND;
  return pounds(hundredths(plainEst1rm(s)), s.unit);
}

// Between two that score the same: the more reps with the same help, else the more weight.
const tieOf = (s) => (helped(s) ? BigInt(s.reps) : weightOf(s));

// Reps with nothing on are counted, not weighed, so they are ranked only against each other, below any other set.
const onlyReps = (s) => !isHold(s) && !helped(s) && Number(s.weight) === 0;
const inItsClass = (s) => (onlyReps(s) ? 0n : 1n);
const alike = (s) => (other) => onlyReps(other) === onlyReps(s);

// A warm-up is part of the workout and its time, and in no other number.
const isSet = (s) => s.warmup !== true;

// A number left out, or a lift with no reps, is in no record and no volume.
export const counts = (s) => isSet(s) && !s.weightNotRecorded && !s.repsNotRecorded && (isHold(s) || s.reps > 0);

// ── distances ─────────────────────────────────────────────────────────────────────────────────

const HUNDREDTH_IN_HUNDRED_THOUSANDTHS_OF_A_METER = { mi: 1_609_344n, km: 1_000_000n, m: 1_000n };
const LEAST_FOR_A_PACE = { mi: 100n, km: 100n, m: 50_000n };

const wentFar = (s) => isHold(s) && Number(s.distance) > 0 && s.distanceUnit != null;
const metersOf = (s) => hundredths(s.distance) * HUNDREDTH_IN_HUNDRED_THOUSANDTHS_OF_A_METER[s.distanceUnit];
const paced = (s) => wentFar(s) && hundredths(s.distance) >= LEAST_FOR_A_PACE[s.distanceUnit];

// ── days ──────────────────────────────────────────────────────────────────────────────────────

const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
// Swedish dates are written 2026-12-26.
const dayWriters = {};
export function plainDay(instant, zone) {
  dayWriters[zone] ??= new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
  return dayWriters[zone].format(new Date(instant));
}
const mondayOf = (date) => {
  let day = date;
  while (new Date(`${day}T00:00:00Z`).getUTCDay() !== 1) day = addDays(day, -1);
  return day;
};

// ── reading History ───────────────────────────────────────────────────────────────────────────

// History is newest first, so two workouts that began at the same moment are already in order.
const oldestFirst = (history) => [...history].reverse().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

// One exercise's workouts, oldest first: [{ workout, sets, all }], `sets` the ones that count.
function workoutsOf(history, exerciseId) {
  return oldestFirst(history).flatMap((workout) => {
    const all = workout.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets);
    return all.length ? [{ workout, all, sets: all.filter(counts) }] : [];
  });
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The best row: the highest first measure, then the highest second, then whichever came first.
function best(rows, ...measures) {
  return rows
    .map((row, at) => ({ row, at }))
    .sort((a, b) => {
      for (const m of measures) if (m(a.row) !== m(b.row)) return compare(m(b.row), m(a.row));
      return a.at - b.at;
    })[0]?.row ?? null;
}

const sum = (rows, of) => rows.reduce((n, row) => n + of(row), 0n);
const reps = (sets) => Number(sum(sets, (s) => BigInt(s.reps)));
const seconds = (sets) => Number(sum(sets, (s) => BigInt(s.durationSeconds ?? 0)));
const volumeOfSet = (s) => lifted(s) * BigInt(s.reps);

// Volume in the exercise's own unit: seconds for a timed one, reps where nothing was ever loaded, else pounds.
function kindOf(sets) {
  if (sets.some(isHold)) return 'seconds';
  return sets.every((s) => lifted(s) === 0n) ? 'reps' : 'load';
}
const volumeOf = (sets, kind) => (kind === 'seconds' ? seconds(sets) : kind === 'reps' ? reps(sets) : asPounds(sum(sets, volumeOfSet)));
const exactVolume = (sets, kind) => (kind === 'load' ? sum(sets, volumeOfSet) : BigInt(volumeOf(sets, kind)));

// Everything the records need about one exercise.
function readExercise(history, exerciseId) {
  const workouts = workoutsOf(history, exerciseId);
  const counted = workouts.filter((w) => w.sets.length);
  const rows = counted.flatMap(({ workout, sets }) => sets.map((s) => ({ s, workout })));
  const kind = rows.length ? kindOf(rows.map((r) => r.s)) : null;
  return {
    workouts, counted, rows, kind,
    timed: rows.some((r) => isHold(r.s)),
    unloaded: rows.every((r) => lifted(r.s) === 0n),
    assisted: rows.some((r) => helped(r.s)),
  };
}

const exerciseIds = (history) => [...new Set(history.flatMap((w) => w.entries.filter((e) => e.sets.length).map((e) => e.exerciseId)))];

const load = (r) => weightOf(r.s);
const tie = (r) => tieOf(r.s);
// The same reps with less help is more.
const harder = (r) => (helped(r.s) ? -load(r) : load(r));
const distanceBest = (r) => r && {
  distance: Number(r.s.distance), distanceUnit: r.s.distanceUnit, durationSeconds: r.s.durationSeconds, sessionStartedAt: r.workout.startedAt,
};

// ── the PRs board ─────────────────────────────────────────────────────────────────────────────

export function plainBoard(history) {
  return exerciseIds(history).flatMap((exerciseId) => {
    const { workouts, counted, rows, kind, timed, unloaded } = readExercise(history, exerciseId);
    if (!rows.length) return [];
    const top = best(rows, (r) => inItsClass(r.s), (r) => scoreOf(r.s), tie);
    // "Heaviest load held" on a hold: the longer one of two equal loads, as on its own page.
    const heaviest = timed ? best(rows.filter((r) => isHold(r.s)), load, (r) => r.s.durationSeconds) : best(rows, load, (r) => r.s.reps);
    const bestSet = best(rows, (r) => volumeOfSet(r.s), load);
    const volume = best(counted, (w) => exactVolume(w.sets, kind));
    const mostReps = best(counted, (w) => reps(w.sets));
    const far = rows.filter((r) => wentFar(r.s));
    const longest = best(far, (r) => metersOf(r.s), (r) => -r.s.durationSeconds);
    // Two paces compared by multiplying out, so nothing is ever divided.
    const fastest = far.filter((r) => paced(r.s)).reduce((held, r) => {
      if (!held) return r;
      const [a, b] = [metersOf(r.s) * BigInt(held.s.durationSeconds), metersOf(held.s) * BigInt(r.s.durationSeconds)];
      return a > b || (a === b && metersOf(r.s) > metersOf(held.s)) ? r : held;
    }, null);
    const oneSet = (value, r) => ({ value, weightLb: asPounds(load(r)), reps: r.s.reps, sessionStartedAt: r.workout.startedAt });
    const wholeWorkout = (value, w) => ({ value, sessionStartedAt: w.workout.startedAt, setCount: w.sets.length });
    return [{
      exerciseId,
      exerciseName: workouts.at(-1).workout.entries.findLast((e) => e.exerciseId === exerciseId).exerciseName,
      best: {
        weight: Number(top.s.weight), reps: top.s.reps, durationSeconds: top.s.durationSeconds ?? null, unit: top.s.unit,
        est1rm: isHold(top.s) ? null : plainEst1rm(top.s), sessionStartedAt: top.workout.startedAt,
        assisted: helped(top.s) || null,
      },
      heaviest: unloaded ? null : oneSet(asPounds(load(heaviest)), heaviest),
      sessionVolume: wholeWorkout(volumeOf(volume.sets, kind), volume),
      bestSetVolume: unloaded || timed ? null : oneSet(asPounds(volumeOfSet(bestSet.s)), bestSet),
      totalReps: timed ? null : wholeWorkout(reps(mostReps.sets), mostReps),
      longestDistance: distanceBest(longest),
      bestPace: distanceBest(fastest),
      bodyweightOnly: unloaded, durationTracked: timed, volumeKind: kind,
      distanceUnit: far.at(-1)?.s.distanceUnit ?? null,
    }];
  });
}

// ── an exercise's records ─────────────────────────────────────────────────────────────────────

export function plainRecords(history, exerciseId, zone) {
  const { counted, rows, kind, timed, unloaded, assisted } = readExercise(history, exerciseId);
  if (!rows.length) return { totalSets: 0 };
  const entry = (value, r) => r && {
    valueLb: value(r), weightLb: asPounds(load(r)), reps: r.s.reps, durationSeconds: r.s.durationSeconds ?? null,
    date: plainDay(r.workout.startedAt, zone),
  };
  const holds = rows.filter((r) => isHold(r.s));
  const volume = best(counted, (w) => exactVolume(w.sets, kind));
  return {
    // A rep count would outrank pounds, so sets with nothing on them are left out of the estimate.
    bestEst1rm: timed ? null : entry((r) => asPounds(scoreOf(r.s)), best(rows.filter((r) => lifted(r.s) !== 0n), (r) => scoreOf(r.s), load)),
    heaviestWeight: assisted ? null : entry((r) => asPounds(load(r)), best(rows, load, (r) => r.s.reps)),
    bestSetVolume: entry((r) => asPounds(volumeOfSet(r.s)), best(rows, (r) => volumeOfSet(r.s), load)),
    bestSessionVolume: {
      valueLb: volumeOf(volume.sets, kind), weightLb: null, reps: null, durationSeconds: null, date: plainDay(volume.workout.startedAt, zone),
    },
    mostReps: timed ? null : entry((r) => r.s.reps, best(rows, (r) => r.s.reps, harder)),
    longestHold: entry((r) => r.s.durationSeconds, best(holds, (r) => r.s.durationSeconds, load)),
    heaviestLoadHeld: entry((r) => asPounds(load(r)), best(holds, load, (r) => r.s.durationSeconds)),
    totalSets: rows.length,
    totalReps: reps(rows.map((r) => r.s)),
    totalHoldSeconds: seconds(rows.map((r) => r.s)),
    totalVolumeLb: asPounds(sum(rows, (r) => volumeOfSet(r.s))),
    bodyweightOnly: unloaded, durationTracked: timed, volumeKind: kind,
    leastHelp: assisted ? entry((r) => asPounds(load(r)), best(rows, (r) => scoreOf(r.s), tie)) : null,
  };
}

// Whether a set is a record after those `before` it: it beats every one of its own class. The first bodyweight
// set after weighted ones beat nothing, so it is a starting mark.
function takesIt(s, before, beats) {
  const rivals = before.filter(alike(s));
  return onlyReps(s) && !rivals.length ? !before.length : rivals.every(beats);
}

// ── an exercise over time ─────────────────────────────────────────────────────────────────────

const firstMonday = (now, zone, weeks) => addDays(mondayOf(plainDay(now, zone)), -7 * (weeks - 1));

export function plainTrend(history, exerciseId, { weeks, zone, now, windowStart = null }) {
  const { counted, kind } = readExercise(history, exerciseId);
  const from = [firstMonday(now, zone, weeks), ...(windowStart ? [plainDay(windowStart, zone)] : [])].sort().at(-1);
  return counted.flatMap(({ workout, sets }, i) => {
    const date = plainDay(workout.startedAt, zone);
    if (date < from) return [];
    const top = best(sets, inItsClass, scoreOf, tieOf);
    const heaviest = best(sets, lifted, (s) => s.reps);
    const before = counted.slice(0, i).flatMap((w) => w.sets);
    return [{
      date, sessionId: workout.id, weightLb: asPounds(weightOf(top)), reps: top.reps, est1rmLb: helped(top) ? null : asPounds(scoreOf(top)),
      isPr: takesIt(top, before, (s) => scoreOf(s) < scoreOf(top) || (helped(top) && scoreOf(s) === scoreOf(top) && s.reps < top.reps)),
      heaviestWeightLb: asPounds(lifted(heaviest)), heaviestWeightReps: heaviest.reps,
      bestSetVolumeLb: asPounds(volumeOfSet(best(sets, volumeOfSet))),
      sessionVolume: volumeOf(sets, kind), volumeKind: kind, totalReps: reps(sets), setCount: sets.length,
      bestHoldSeconds: sets.some(isHold) ? Math.max(...sets.map((s) => s.durationSeconds ?? 0)) : null,
      totalHoldSeconds: seconds(sets),
    }];
  });
}

// ── all of training ───────────────────────────────────────────────────────────────────────────

export function plainOverview(history, { weeks, zone, now }) {
  const workouts = history
    .map((w) => ({ day: plainDay(w.startedAt, zone), sets: w.entries.flatMap((e) => e.sets) }))
    .filter((w) => w.sets.length);
  const today = plainDay(now, zone);
  const thisWeek = mondayOf(today);
  const inWeek = (monday) => workouts.filter((w) => mondayOf(w.day) === monday);
  const volume = (list) => asPounds(sum(list.flatMap((w) => w.sets).filter(counts), volumeOfSet));
  // Time worked: a hold's, or what a timed routine measured for a set of reps.
  const worked = (list) => list.flatMap((w) => w.sets).reduce((n, s) => n + (s.durationSeconds ?? s.elapsedSeconds ?? 0), 0);
  const setsOf = (list) => list.flatMap((w) => w.sets).filter(isSet);
  const between = (a, b) => workouts.filter((w) => w.day >= a && w.day <= b);

  // This week can still be trained, so an empty one so far doesn't end the streak.
  let streak = 0;
  let week = inWeek(thisWeek).length ? thisWeek : addDays(thisWeek, -7);
  while (inWeek(week).length) {
    streak += 1;
    week = addDays(week, -7);
  }
  const days = [...new Set(between(addDays(today, -181), today).map((w) => w.day))].sort();
  return {
    weeks: Array.from({ length: weeks }, (_, i) => {
      const weekStart = addDays(thisWeek, -7 * (weeks - 1 - i));
      const list = inWeek(weekStart);
      return {
        weekStart, workoutCount: list.length, totalVolumeLb: volume(list), totalSets: setsOf(list).length,
        totalReps: reps(setsOf(list)), totalHoldSeconds: worked(list),
      };
    }),
    currentStreakWeeks: streak,
    workoutsThisWeek: inWeek(thisWeek).length,
    workoutsLastWeek: inWeek(addDays(thisWeek, -7)).length,
    volumeThisMonthLb: volume(between(addDays(today, -29), today)),
    volumeLastMonthLb: volume(between(addDays(today, -59), addDays(today, -30))),
    workoutDays: days.map((date) => {
      const list = workouts.filter((w) => w.day === date);
      return { date, sessionCount: list.length, setCount: setsOf(list).length, activeSeconds: worked(list) };
    }),
  };
}

// ── Trends' top card ──────────────────────────────────────────────────────────────────────────

// The period, and the same days of the one before it (null unless they were training by its first week).
// `weeks` null is All: from the first workout.
export function plainPeriod(history, { weeks, zone, now }) {
  const today = plainDay(now, zone);
  const workouts = history.map((w) => ({ day: plainDay(w.startedAt, zone), sets: w.entries.flatMap((e) => e.sets) }))
    .filter((w) => w.sets.length && w.day <= today);
  const first = workouts.map((w) => w.day).sort()[0];
  const total = (a, b) => {
    const list = workouts.filter((w) => w.day >= a && w.day <= b);
    const sets = list.flatMap((w) => w.sets);
    return {
      workoutCount: list.length, totalSets: sets.filter(isSet).length, totalReps: reps(sets.filter(isSet)), totalVolumeLb: asPounds(sum(sets.filter(counts), volumeOfSet)),
      totalHoldSeconds: sets.reduce((n, s) => n + (s.durationSeconds ?? s.elapsedSeconds ?? 0), 0),
    };
  };
  const from = weeks ? firstMonday(now, zone, weeks) : first;
  const earlier = weeks && addDays(from, -7 * weeks);
  return {
    totals: total(from, today),
    before: weeks && first <= addDays(earlier, 6) ? total(earlier, addDays(today, -7 * weeks)) : null,
    between: total,
  };
}

// ── an exercise's own page ────────────────────────────────────────────────────────────────────

// Each workout's best estimate among the sets with weight on, and its farthest and fastest in meters.
export function plainLine(history, exerciseId) {
  return readExercise(history, exerciseId).counted.map(({ workout, sets }) => {
    const loaded = sets.filter((s) => !isHold(s) && lifted(s) > 0n);
    const far = sets.filter(wentFar);
    return {
      sessionId: workout.id,
      loadedEst1rmLb: loaded.length ? asPounds(scoreOf(best(loaded, scoreOf))) : null,
      farthest: far.length ? metersOf(best(far, metersOf)) : null,
      paced: far.some(paced),
    };
  });
}

// ── what each set earned as it was logged ─────────────────────────────────────────────────────

// For each workout, oldest first: { workoutId, exerciseId, sets: [[measures]], volume }. A set takes a record
// when it beats every set before it (est. 1RM: see takesIt, and equal with more weight on is enough, or
// with more reps on an assisted machine). One with a distance is judged on
// distance and pace alone, and its first is a starting mark; so is a first workout's volume. Help is no weight and
// makes reps easy, so an assisted machine takes neither of those two.
export function plainBadges(history, exerciseId) {
  const { workouts, kind } = readExercise(history, exerciseId);
  const before = [];
  return workouts.map(({ workout, all, sets }, w) => ({
    workoutId: workout.id,
    sets: all.map((s) => {
      const earlier = [...before];
      if (!counts(s)) return [];
      before.push(s);
      if (wentFar(s)) {
        const runs = earlier.filter(wentFar);
        const pacedRuns = runs.filter(paced);
        return [
          runs.length && runs.every((r) => metersOf(s) > metersOf(r)) ? 'longestDistance' : null,
          paced(s) && pacedRuns.length
            && pacedRuns.every((r) => metersOf(s) * BigInt(r.durationSeconds) > metersOf(r) * BigInt(s.durationSeconds)) ? 'bestPace' : null,
        ].filter(Boolean);
      }
      const beats = (r) => scoreOf(s) > scoreOf(r) || (scoreOf(s) === scoreOf(r) && tieOf(s) > tieOf(r));
      return [
        lifted(s) > 0n && earlier.every((r) => lifted(s) > lifted(r)) ? 'heaviest' : null,
        takesIt(s, earlier, beats) ? 'est1rm' : null,
      ].filter(Boolean);
    }),
    volume: sets.length > 0 && !all.some(wentFar) && !sets.some(helped) && exactVolume(sets, kind) > 0n
      && workouts.slice(0, w).some((x) => x.sets.length)
      && workouts.slice(0, w).filter((x) => x.sets.length).every((x) => exactVolume(sets, kind) > exactVolume(x.sets, kind)),
  }));
}
