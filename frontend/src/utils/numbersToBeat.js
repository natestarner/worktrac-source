import { EST_1RM_REP_CAP, isAssisted, outranks, ranksOnValue } from './formulas';
import { hasDistance } from './distance';
import { setPrTypes } from './prDetection';

// "Beat these next time", under the card of a finished workout: up to three of its lifts, each with the set that would
// be a PR (Nate, 2026-12-30). It is asked of the celebration's own rule (prDetection.js#setPrTypes) against everything
// this person has done, today included, so what it promises is what Log then celebrates.
//
// One more rep than today's best set, or two or three when an earlier day still stands above it. Past the reps an
// estimate counts (EST_1RM_REP_CAP) it is one step more weight instead. A lift whose record is further off than that
// is left out: it is not a next time. So are holds, runs and assisted machines, which have no such number.

const AT_MOST = 3;
const REPS_AWAY = 3;

const counts = (set) => ranksOnValue(set) && set.durationSeconds == null && !hasDistance(set) && !isAssisted(set);
const bestOf = (sets) => sets.reduce((best, set) => (best == null || outranks(set, best) ? set : best), null);

// An exercise a coming week of their program has a weight for (`planned`) is left out: two numbers for next time argue.
//
// `sessions` is the flat History, `live` the workout still in progress when History lacks some of it; `workoutId` is
// the workout just done. Null when there is nothing to name. `isPr`: whether History here is all there is. On Free
// an older, better set may be hidden, and then it is a number to beat and not called a PR.
export function numbersToBeat(sessions, { live = null, workoutId, weightIncrement, hiddenSessions = 0, planned = new Set() }) {
  const all = live ? [live, ...sessions.filter((s) => s.id !== live.id)] : sessions;
  const workout = all.find((s) => s.id === workoutId);
  const lifts = [];
  for (const { exerciseId, exerciseName, sets } of workout?.entries ?? []) {
    if (planned.has(exerciseId)) continue;
    const today = bestOf(sets.filter(counts));
    if (!today) continue;
    const ever = all.flatMap((s) => s.entries).filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets).filter(counts);
    const bodyweight = ever.filter((set) => Number(set.weight) === 0);
    const bests = { best: bestOf(ever), bodyweightReps: bodyweight.length ? Math.max(...bodyweight.map((s) => s.reps)) : null, heaviestLb: Infinity };
    const next = nextUp(today, weightIncrement).find(({ set }) => setPrTypes(set, bests).length > 0);
    if (next) lifts.push({ exerciseId, name: exerciseName, today, ...next });
  }
  if (lifts.length === 0) return null;
  return { lifts: lifts.sort((a, b) => a.away - b.away).slice(0, AT_MOST), isPr: hiddenSessions === 0 };
}

function nextUp({ weight, reps, unit }, weightIncrement) {
  const more = (n) => ({ set: { weight: Number(weight), reps: Number(reps) + n, unit }, away: n });
  const repsUp = Array.from({ length: REPS_AWAY }, (_, i) => more(i + 1));
  if (Number(weight) === 0) return repsUp;
  const heavier = { set: { weight: Number(weight) + weightIncrement, reps: Number(reps), unit }, away: REPS_AWAY + 1 };
  return [...repsUp.filter(({ set }) => set.reps <= EST_1RM_REP_CAP), heavier];
}

// The line under the heading.
export function beatText({ lifts, isPr }) {
  if (!isPr) return 'A little more than today.';
  const which = ['', '', ' on either', ' on any of them'][lifts.length];
  return lifts.every(({ away }) => away === 1) ? `One more rep${which} is a PR.` : `${lifts.length === 1 ? 'That would be' : 'Any of them is'} a PR.`;
}
