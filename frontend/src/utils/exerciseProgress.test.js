import { describe, expect, it } from 'vitest';
import { NOW, ZONE, dayAgo, digestsOf, every, hold, lift, run } from '../test/trendsHistory';
import { bestAtEachRepCount, exerciseProgress, exercisesInPeriod } from './exerciseProgress';

const RANGE = { weeks: 12, zone: ZONE, now: NOW };
const progress = (log, id, over) => exerciseProgress(digestsOf(log), id, { ...RANGE, ...over });

describe('exerciseProgress', () => {
  it('has a point per workout, oldest first, with its sets and its note', () => {
    const { points, name, workoutCount } = progress(
      { 1: { 1: { sets: [lift(145, 5)], note: 'Belt on' } }, 8: { 1: [lift(135, 5)] }, 200: { 1: [lift(95, 5)] } },
      1,
    );
    expect(name).toBe('Bench Press');
    expect(points.map((p) => [p.date, p.note, p.sets.length])).toEqual([
      [dayAgo(8), null, 1],
      [dayAgo(1), 'Belt on', 1],
    ]);
    // Its totals are over everything here, as its records are.
    expect(workoutCount).toBe(3);
  });

  it('counts sets as each day does, without the warm-ups', () => {
    expect(progress({ 1: { 1: [{ ...lift(45, 10), warmup: true }, lift(145, 5), lift(145, 4)] } }, 1).setCount).toBe(2);
  });

  it('counts a day with only a warm-up as no workout, though it is in History', () => {
    const bar = { ...lift(45, 10), warmup: true };
    expect(progress({ 1: { 1: [bar, lift(145, 5)] }, 8: { 1: [bar] } }, 1)).toMatchObject({ workoutCount: 1, daysDone: 2 });
  });

  it('marks a record, but never the first workout, which beat nothing', () => {
    const { points } = progress({ 1: { 1: [lift(145, 5)] }, 8: { 1: [lift(120, 5)] }, 15: { 1: [lift(135, 5)] } }, 1);
    expect(points.map((p) => p.isPr)).toEqual([false, false, true]);
  });

  it('is measured in what the workouts in view were', () => {
    expect(progress({ 1: { 1: [lift(135, 5)] } }, 1).kind).toBe('weight');
    expect(progress({ 1: { 4: [hold(60)] } }, 4).kind).toBe('time');
    expect(progress({ 1: { 5: [run(3, 1600)] }, 3: { 5: [hold(900)] } }, 5).kind).toBe('distance');
    // One weighted pull-up last year must not leave this month's bodyweight ones with no line.
    const pullUps = { 1: { 3: [lift(0, 9)] }, 300: { 3: [lift(25, 3)] } };
    expect(progress(pullUps, 3).kind).toBe('reps');
    expect(progress(pullUps, 3, { weeks: 260 }).kind).toBe('weight');
  });

  it('reads a run by how far and how fast, and marks the farthest', () => {
    const { points, distanceUnit, totalDistance } = progress(
      { 1: { 5: [run(3, 1500)] }, 5: { 5: [run(4, 2400)] }, 9: { 5: [run(3, 1800)] } },
      5,
      { style: 'pace' },
    );
    expect(points.map((p) => [p.distance, p.pace, p.isPr])).toEqual([[3, 600, false], [4, 600, true], [3, 500, false]]);
    expect([distanceUnit, totalDistance]).toEqual(['mi', 10]);
  });

  it('leaves a sprint too short for Best pace off the pace line, unless there is nothing else', () => {
    const pace = (log) => progress(log, 5, { style: 'pace' }).points.map((p) => p.pace);
    expect(pace({ 1: { 5: [run(0.25, 90), run(2, 1200)] }, 3: { 5: [run(0.25, 90)] } })).toEqual([null, 600]);
    expect(pace({ 1: { 5: [run(0.25, 90)] } })).toEqual([360]);
  });

  it('marks the farthest by the exact distance, whatever unit it is read in', () => {
    const km = (distance) => ({ ...run(distance, 1800), distanceUnit: 'km' });
    const { points } = progress({ 1: { 5: [run(1, 600)] }, 5: { 5: [km(5.01)] }, 9: { 5: [km(5)] } }, 5);
    expect(points.map((p) => p.isPr)).toEqual([false, true, false]);
  });

  it('is null for an exercise with no sets here, and empty for one not done lately', () => {
    expect(progress({ 1: { 1: [lift(135, 5)] } }, 99)).toBeNull();
    expect(progress({ 200: { 1: [lift(135, 5)] } }, 1)).toMatchObject({ points: [], lastWorkout: dayAgo(200) });
  });
});

describe('exercisesInPeriod', () => {
  it('lists what was done in the period, the most trained first', () => {
    const log = every(3, 30, 0, (day) => ({ 3: [lift(0, 8)], ...(day % 2 ? { 1: [lift(135, 5)] } : {}) }));
    log[200] = { 2: [lift(100, 10)] };
    expect(exercisesInPeriod(digestsOf(log), RANGE).map((e) => e.name)).toEqual(['Pull-up', 'Bench Press']);
  });
});

describe('bestAtEachRepCount', () => {
  const best = (...sets) => bestAtEachRepCount(digestsOf({ 1: { 1: sets } }), 1)?.map((b) => [b.reps, b.weightLb]) ?? null;

  it('keeps the heaviest at each count, and drops one beaten for more reps', () => {
    expect(best(lift(200, 3), lift(185, 5), lift(180, 4), lift(140, 12), lift(100, 12))).toEqual([[3, 200], [5, 185], [12, 140]]);
  });

  it('needs three, because the ends repeat the records above it', () => {
    expect(best(lift(200, 3), lift(185, 5))).toBeNull();
    expect(best(lift(0, 3), lift(0, 5), lift(0, 8))).toBeNull();
  });

  it('shows five at most, both ends kept', () => {
    const many = best(...[1, 2, 3, 4, 5, 6, 8, 10, 12].map((reps) => lift(300 - reps * 10, reps)));
    expect(many).toHaveLength(5);
    expect([many[0][0], many[4][0]]).toEqual([1, 12]);
  });

  it('gives a tie to the workout that did it first', () => {
    const tie = { 1: [lift(200, 3), lift(185, 5), lift(140, 12)] };
    const [first] = bestAtEachRepCount(digestsOf({ 1: tie, 20: tie }), 1);
    expect(first.startedAt.slice(0, 10)).toBe(dayAgo(20));
  });
});
