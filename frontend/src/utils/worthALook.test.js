import { describe, expect, it } from 'vitest';
import { digestSessions } from './statsFromHistory';
import { worthALook } from './worthALook';

// Day 0 is today, Saturday Dec 26 2026; day 7 is a week ago.
const NOW = Date.parse('2026-12-26T18:00:00Z');
const CATALOG = [
  { id: 1, name: 'Lateral Raise', primaryMuscles: ['shoulders'], secondaryMuscles: [] },
  { id: 2, name: 'Calf Raise', primaryMuscles: ['calves'], secondaryMuscles: [] },
  { id: 3, name: 'Squat', primaryMuscles: ['quads'], secondaryMuscles: ['calves'] },
  { id: 4, name: 'Calf Stretch', primaryMuscles: ['calves'], secondaryMuscles: [], countsTowardMuscles: false },
  { id: 5, name: 'Pull-up', primaryMuscles: ['lats'], secondaryMuscles: [] },
];
const name = (id) => CATALOG.find((e) => e.id === id).name;
const set = (weight, reps, extra) => ({ weight, reps, unit: 'lb', ...extra });
// { daysAgo: [[exerciseId, weight, reps], ...] }
function digests(log) {
  const sessions = Object.entries(log)
    .sort((a, b) => a[0] - b[0])
    .map(([ago, entries]) => ({
      id: 1000 - Number(ago),
      startedAt: new Date(NOW - ago * 864e5).toISOString(),
      entries: entries.map(([id, w, r, extra]) => ({ exerciseId: id, exerciseName: name(id), sets: [set(w, r, extra)] })),
    }));
  return [digestSessions(sessions)];
}
const look = (log, opts) => worthALook(digests(log), CATALOG, { zone: 'America/New_York', now: NOW, ...opts });
const kinds = (log) => look(log).map((l) => l.kind);
// The same entries every `step` days, from `from` days ago to `to`.
function every(step, from, to, entries, log = {}) {
  for (let d = from; d >= to; d -= step) log[d] = [...(log[d] ?? []), ...(typeof entries === 'function' ? entries(d) : entries)];
  return log;
}

describe('worthALook: a lift that has been level', () => {
  // Climbs to 25 lb by day 98, then stays.
  const level = every(7, 154, 0, (d) => [[1, d > 98 ? 15 : 25, 10]]);

  it('says how long the best has stood, and what it was', () => {
    const [line] = look(level);
    expect(line).toMatchObject({ kind: 'level', name: 'Lateral Raise', weeks: 14 });
    expect(line.best).toMatchObject({ weightLb: 25, reps: 10 });
  });

  it('says nothing before eight weeks, or once it has been level for half a year', () => {
    expect(kinds(every(7, 105, 0, (d) => [[1, d > 49 ? 15 : 25, 10]]))).toEqual([]);
    expect(kinds(every(7, 280, 0, (d) => [[1, d > 200 ? 15 : 25, 10]]))).toEqual([]);
  });

  it('says nothing about a lift that is climbing back, or in a planned light block', () => {
    expect(kinds(every(7, 154, 0, (d) => [[1, d > 98 ? 30 : 30 - d / 10, 10]]))).toEqual([]);
    expect(kinds(every(7, 154, 0, (d) => [[1, d > 98 ? 30 : 20, 10]]))).toEqual([]);
  });

  it('starts the count again after a break', () => {
    const away = { ...level };
    for (const d of [42, 35, 28]) delete away[d];
    expect(kinds(away)).toEqual([]);
  });

  it('leaves out a lift nobody does any more, holds, stretches and cardio', () => {
    const stopped = every(7, 154, 21, (d) => [[1, d > 98 ? 15 : 25, 10]]);
    expect(look(every(7, 154, 0, [[5, 0, 8]], stopped))[0]).toMatchObject({ kind: 'level', name: 'Pull-up' });
    expect(kinds(every(7, 154, 0, [[5, 0, 0, { durationSeconds: 60 }]]))).toEqual([]);
    expect(kinds(every(7, 154, 0, [[4, 10, 10]]))).toEqual([]);
  });

  it('counts reps on a bodyweight move', () => {
    const [line] = look(every(7, 154, 0, (d) => [[5, 0, d > 98 ? 6 : 9]]));
    expect(line).toMatchObject({ kind: 'level', name: 'Pull-up' });
    expect(line.best).toMatchObject({ weightLb: 0, reps: 9 });
  });
});

describe('worthALook: a muscle left out', () => {
  const others = () => every(3, 120, 0, (d) => [[5, 0, 5 + Math.round((120 - d) / 10)]]);
  const calves = (from, to, log = others()) => every(6, from, to, [[2, 100, 12]], log);
  const muscles = (log) => look(log).filter((l) => l.kind === 'muscle');

  it('names a muscle that is usually trained and has had nothing for weeks', () => {
    expect(muscles(calves(120, 30))).toMatchObject([{ code: 'calves', name: 'Calves', weeks: 4 }]);
  });

  it('waits three weeks, and stops after eight', () => {
    expect(muscles(calves(120, 18))).toEqual([]);
    expect(muscles(calves(120, 60))).toEqual([]);
  });

  it('says nothing when another exercise has worked it, as a helper or in a stretch', () => {
    expect(muscles(every(9, 27, 0, [[3, 100, 5]], calves(120, 30)))).toEqual([]);
    expect(muscles(every(9, 27, 0, [[4, 0, 0, { durationSeconds: 30 }]], calves(120, 30)))).toEqual([]);
  });

  it('leaves alone a muscle that was only tried', () => {
    expect(muscles(every(6, 42, 30, [[2, 100, 12]], others()))).toEqual([]);
  });

  it('never counts a break against a muscle', () => {
    const log = calves(120, 30);
    for (const d of Object.keys(log)) if (d < 27 && d > 9) delete log[d];
    expect(muscles(log)).toEqual([]);
  });
});

describe('worthALook: who it speaks to', () => {
  it('says nothing to somebody new, somebody away, or without a catalog', () => {
    expect(look({})).toEqual([]);
    expect(look({ 1: [[1, 25, 10]] })).toEqual([]);
    const away = every(7, 154, 14, (d) => [[1, d > 112 ? 15 : 25, 10]]);
    expect(look(away)).toEqual([]);
    expect(worthALook(digests({ 1: [[1, 25, 10]] }), undefined, { zone: 'UTC', now: NOW })).toEqual([]);
  });
});
