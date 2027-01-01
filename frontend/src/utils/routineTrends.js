import { exercisesInPeriod } from './exerciseProgress';
import { isWorkingSet } from './formulas';
import { digestSessions, isoDay, localDay, trendsRange } from './statsFromHistory';
import { writtenStep } from './stepAlternatives';
import { MAIN, isTimedRoutine, roundsAt, sectionOf } from './timedSteps';

// A routine over time, for Trends: which routines were done, how often, and how each exercise went in them.
//
// Read off the same History every other number there is. Each workout is cut down to the sets done in the routine
// (HistorySessionDto.runs), in the shape a workout has, so the folds Trends and an exercise's page use work on a
// routine unchanged. One cut is one TIME the routine was done: twice in a workout is two times, and two routines
// in a workout are one time each, with their own sets. A second start that only carried on, with exercises the first
// hadn't done (a trainer began it on the iPad, the client went on with it on their phone), is the same time.
//
// A routine is its ID. It shows the name it has now, so renaming it keeps its history; one since deleted shows
// the last name it had. Nothing from before runs were kept (2.2) can be tied to a routine, and neither can a set
// added to a past workout.

// History says which sets by position, or not at all when they were all of the workout's.
const partsOf = (run, session) =>
  run.parts ?? session.entries.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets.map((_, i) => i) }));

// [{ routineId, name, time }], the first done first.
function timesIn(session) {
  return carriedOn((session.runs ?? []).map((run, nth) => {
    const byExercise = new Map(session.entries.map((e) => [e.exerciseId, e]));
    const entries = partsOf(run, session)
      .map(({ exerciseId, sets }) => {
        const entry = byExercise.get(exerciseId);
        return entry && { ...entry, sets: sets.map((i) => entry.sets[i]).filter(Boolean) };
      })
      .filter((entry) => entry?.sets.length);
    return {
      routineId: run.routineId,
      name: run.routineName,
      time: {
        id: nth === 0 ? session.id : `${session.id}:${nth}`,
        sessionId: session.id,
        startedAt: session.startedAt,
        seconds: run.seconds ?? null,
        ...(run.program && { program: run.program }),
        entries,
      },
    };
  }));
}

function carriedOn(done) {
  const times = [];
  for (const next of done) {
    // Its last time so far. (Not findLastIndex, which iOS has only since 15.4; the app supports 15.0.)
    const at = times.map((t) => t.routineId).lastIndexOf(next.routineId);
    const { time } = times[at] ?? {};
    if (time && !next.time.entries.some((e) => time.entries.some((had) => had.exerciseId === e.exerciseId))) {
      const seconds = (time.seconds ?? 0) + (next.time.seconds ?? 0) || null;
      times[at] = { ...times[at], time: { ...next.time, ...time, seconds, entries: [...time.entries, ...next.time.entries] } };
    } else times.push(next);
  }
  return times;
}

// { routineId: { name, times } } for a run of workouts, newest first as History is.
function cut(sessions) {
  const routines = new Map();
  for (const session of sessions ?? []) {
    for (const { routineId, name, time } of timesIn(session).reverse()) {
      if (!time.entries.length) continue;
      if (!routines.has(routineId)) routines.set(routineId, { name, times: [] });
      routines.get(routineId).times.push(time);
    }
  }
  return routines;
}

// One per month the sync did not touch (statsFromHistory.js#monthDigest): logging a set cuts one month again.
const cuts = new WeakMap();
function cutOnce(month, sessions) {
  if (!cuts.has(month)) cuts.set(month, cut(sessions));
  return cuts.get(month);
}
const digests = new WeakMap();
function digestOnce(times) {
  if (!digests.has(times)) digests.set(times, digestSessions(times));
  return digests.get(times);
}

// The workout in progress with the sets still waiting to sync, which carry their routine themselves
// (useSessionEntries). They join the time History already has for it, if any. The server drops a set of an
// exercise that isn't in the routine; `routines`, the ones on this device, say so before it can.
function withQueuedRuns(live, synced, routines) {
  const runs = (synced?.runs ?? []).map((run) => ({
    ...run,
    parts: partsOf(run, synced).map((part) => ({ ...part, sets: [...part.sets] })),
  }));
  for (const { exerciseId, sets } of live.entries) {
    sets.forEach((set, at) => {
      const { routineId, routineName, startedAt, stepId } = set.routineRun ?? {};
      if (routineId == null) return;
      const routine = routines.find((r) => r.id === routineId);
      if (stepId == null && routine && !exerciseIdsOf(routine).has(exerciseId)) return;
      let run = runs.filter((r) => r.routineId === routineId).pop();
      if (!run) runs.push((run = { routineId, routineName: routineName ?? routine?.name, seconds: null, parts: [] }));
      let part = run.parts.find((p) => p.exerciseId === exerciseId);
      if (!part) run.parts.push((part = { exerciseId, sets: [] }));
      part.sets.push(at);
      const seconds = Math.round((Date.parse(set.loggedAt) - Date.parse(startedAt)) / 1000);
      if (seconds > (run.seconds ?? 0)) run.seconds = seconds;
    });
  }
  return { ...live, runs };
}

// Every exercise that belongs to the routine as it is now: at each step the one this person does, the
// routine's own where that is another (utils/stepAlternatives.js), and the alternatives on offer.
export function exerciseIdsOf(routine) {
  return new Set((routine?.exercises ?? []).flatMap(idsAt));
}
const idsAt = (step) => [step.exerciseId, writtenStep(step).exerciseId, ...(step.alternatives ?? []).map((a) => a.exerciseId)];

// Whether a time ended before the routine did, for "Started today" (Nate, 2026-12-30). History keeps the sets and not
// how the routine ended, so it is judged by them: its last exercise was reached, for every round where the clock plays
// them, with at least half of the others done. Skipping one on the way, a set fewer than planned or leaving out the
// cool-down is still doing it. A swap to an exercise that isn't in the routine stands in for a missing one.
export function stoppedEarly(routine, time) {
  const all = routine?.exercises ?? [];
  const main = all.filter((step) => sectionOf(step) === MAIN);
  const steps = main.length ? main : all;
  if (!steps.length) return false;
  const setsAt = (step) => {
    const ids = idsAt(step);
    return time.entries.filter((e) => ids.includes(e.exerciseId)).reduce((sum, e) => sum + e.sets.length, 0);
  };
  const known = exerciseIdsOf(routine);
  const swappedIn = time.entries.filter((e) => !known.has(e.exerciseId)).length;
  const done = steps.filter((step) => setsAt(step) > 0).length + swappedIn;
  const last = steps[steps.length - 1];
  // The same exercise can come up more than once on the way to the end. Its own, not the alternatives: two that both
  // offer Bird Dog are still two exercises, and counting them as one asked for more sets than the routine has.
  const own = (step) => [step.exerciseId, writtenStep(step).exerciseId];
  const plays = steps
    .filter((step) => own(step).some((id) => own(last).includes(id)))
    .reduce((sum, step) => sum + (isTimedRoutine(routine) ? roundsAt(routine, step) : 1), 0);
  if (setsAt(last) === 0) return done < steps.length;
  return setsAt(last) < plays || done < steps.length / 2;
}

const doneToday = (times, now = new Date()) => times.filter((t) => new Date(t.startedAt).toDateString() === now.toDateString());

// Whether every time these were done today stopped early. False when none is here to judge by.
export function onlyStartedToday(routine, times, now = new Date()) {
  const today = doneToday(times, now);
  return today.length > 0 && today.every((t) => stoppedEarly(routine, t));
}

// Every routine this person has done: Map of id to { routineId, name, routine, times, digests }.
//   routine  as it is now, null when it is no longer theirs
//   times    each time, newest first: { id, sessionId, startedAt, seconds, entries }
//   digests  the same times for the folds, oldest first
// `history` is History's cache value and `live` the workout in progress (useStatsFromHistory).
export function routinesDone(history, { live = null, routines = [] } = {}) {
  const months = Array.isArray(history)
    ? [[history, history]]
    : Object.keys(history?.months ?? {})
        .sort()
        .map((key) => [history.months[key], history.months[key].sessions]);
  let synced = null;
  const parts = months.map(([month, sessions]) => {
    const copy = live?.id != null ? sessions.find((s) => s.id === live.id) : null;
    if (!copy) return cutOnce(month, sessions);
    synced = copy;
    return cut(sessions.filter((s) => s !== copy));
  });
  if (live) parts.push(cut([withQueuedRuns(live, synced, routines)]));

  const done = new Map();
  for (const part of parts) {
    for (const [routineId, { name, times }] of part) {
      if (!done.has(routineId)) {
        const routine = routines.find((r) => r.id === routineId) ?? null;
        done.set(routineId, { routineId, routine, name, times: [], digests: [] });
      }
      const entry = done.get(routineId);
      entry.name = entry.routine?.name ?? name;
      entry.times.unshift(...times);
      entry.digests.push(digestOnce(times));
    }
  }
  return done;
}

// The routine's own id, or for a program's copy of a listed routine that one's, while it is on the list.
export function countedAs(routineId, routines) {
  const listed = routines.find((r) => r.id === routineId)?.listedRoutineId;
  return listed != null && routines.some((r) => r.id === listed) ? listed : routineId;
}

// A listed routine and the copies programs made of it as one, however a copy was changed (Nate, 2027-01-01: twice on its
// own and once in a program is 3 times), as the server counts them (RoutineRunService.tallies). `done` is routinesDone's.
// Trends only: a program's own screens match by the copy.
export function withProgramCopies(done, routines) {
  const all = new Map();
  for (const entry of done.values()) {
    const id = countedAs(entry.routineId, routines);
    all.set(id, [...(all.get(id) ?? []), entry]);
  }
  return new Map([...all].map(([id, entries]) => {
    if (entries.length === 1 && entries[0].routineId === id) return [id, entries[0]];
    const routine = routines.find((r) => r.id === id);
    const times = entries.flatMap((e) => e.times).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return [id, { routineId: id, routine, name: routine.name, times, digests: [digestSessions(times)] }];
  }));
}

// Whether everything they did of a routine today, in a program too, stopped early, each judged by the version done.
export function onlyStartedAnyToday(routine, routines, history, live) {
  const versions = [routine, ...routines.filter((r) => r.listedRoutineId === routine.id)];
  const done = routinesDone(history, { live, routines: versions });
  const today = versions.filter((v) => doneToday(done.get(v.id)?.times ?? []).length > 0);
  return today.length > 0 && today.every((v) => onlyStartedToday(v, done.get(v.id).times));
}

export const setCount = (time) => time.entries.reduce((sum, e) => sum + e.sets.filter(isWorkingSet).length, 0);

// The usual length of the times given, in seconds, or null when none could be measured.
export function averageSeconds(times) {
  const measured = times.map((t) => t.seconds).filter((s) => s > 0);
  return measured.length ? Math.round(measured.reduce((a, b) => a + b, 0) / measured.length) : null;
}

const MAX_MARKS = 26;
const MAX_MONTH_MARKS = 12;

// The routines done in the range, the most done first, each with `inPeriod` (its times there), `lastDay` and
// `marks`: how many times in each week of `period` (trendsPeriod.js), or in each of its last months, so every
// row of the card is on one scale.
export function routinesInPeriod(done, period, { weeks, zone, now }) {
  const { today, rangeStart } = trendsRange({ weeks, zone, now });
  const columns = period.bars.slice(-Math.min(period.barsInView, period.monthly ? MAX_MONTH_MARKS : MAX_MARKS));
  return [...done.values()]
    .map((entry) => {
      const inPeriod = entry.times.filter((t) => {
        const day = localDay(t.startedAt, zone);
        return day >= rangeStart && day <= today;
      });
      const days = inPeriod.map((t) => isoDay(localDay(t.startedAt, zone)));
      return {
        ...entry,
        inPeriod,
        lastDay: days[0] ?? null,
        marks: columns.map((bar) => days.filter((day) => day >= bar.from && day <= bar.to).length),
      };
    })
    .filter((entry) => entry.inPeriod.length > 0)
    .sort((a, b) => b.inPeriod.length - a.inPeriod.length || (a.lastDay < b.lastDay ? 1 : -1));
}

// The exercises done in the routine in the range, in its order, as exerciseProgress.js has them, plus:
//   current  still part of it: in it now, offered as an alternative, or done the last time (a swap)
//   clocked  a hold the routine's own clock ended: how long it lasted is the routine's doing, so a longer one
//            is not progress
export function routineExercises(entry, range) {
  const now = entry.routine && exerciseIdsOf(entry.routine);
  const lastTime = new Set(entry.times[0].entries.map((e) => e.exerciseId));
  const order = [...(now ?? lastTime)];
  const at = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  return exercisesInPeriod(entry.digests, range)
    .map((exercise) => ({
      ...exercise,
      current: !now || now.has(exercise.exerciseId) || lastTime.has(exercise.exerciseId),
      clocked: exercise.kind === 'time' && exercise.points.some((p) => p.sets.some((s) => s.clockTimed)),
    }))
    .sort((a, b) => at(a.exerciseId) - at(b.exerciseId));
}
