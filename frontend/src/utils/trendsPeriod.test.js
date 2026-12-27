import { describe, expect, it } from 'vitest';
import { NOW, ZONE, dayAgo, digestsOf, every, hold, lift } from '../test/trendsHistory';
import { ALL_WEEKS, trendsPeriod } from './trendsPeriod';

const period = (log, weeks, windowStart) => trendsPeriod(digestsOf(log), { weeks, zone: ZONE, now: NOW, windowStart });
const bench = () => ({ 1: [lift(100, 10), lift(100, 10)] });

describe('trendsPeriod', () => {
  it('adds up the period, in whole weeks from Monday', () => {
    // Day 26 is the first Monday of the last four weeks; day 27 is the Sunday before it.
    const { totals, from, to } = period({ 1: bench(), 26: { ...bench(), 4: [hold(90)] }, 27: bench() }, 4);
    expect([from, to]).toEqual([dayAgo(26), dayAgo(0)]);
    expect(totals).toEqual({ workoutCount: 2, totalVolumeLb: 4000, totalSets: 5, totalReps: 40, totalHoldSeconds: 90 });
  });

  it('compares with the same days of the weeks before, so a week just begun is not held against a whole one', () => {
    // Today is a Saturday, so the Sunday that closed the period before (day 27) is left out.
    const { before } = period({ 1: bench(), 27: bench(), 30: bench(), 54: bench() }, 4);
    expect(before.workoutCount).toBe(2);
  });

  it('knows that is less than whole weeks, which an average of it is over', () => {
    const daily = every(1, 80, 0, bench);
    const monday = trendsPeriod(digestsOf(daily), { weeks: 4, zone: ZONE, now: NOW - 5 * 864e5 });
    expect(monday.before.workoutCount / monday.weeksBefore).toBeCloseTo(7);
  });

  it('compares with nothing when they had not started, or when Free cannot see that far back', () => {
    expect(period({ 1: bench(), 40: bench() }, 4).before).toBeNull();
    const log = every(3, 200, 1, bench);
    expect(period(log, 4, new Date(NOW - 90 * 864e5).toISOString()).before).not.toBeNull();
    expect(period(log, 12).before).not.toBeNull();
    expect(period(log, 12, new Date(NOW - 90 * 864e5).toISOString()).before).toBeNull();
    expect(period(log, ALL_WEEKS).before).toBeNull();
  });

  it('starts All at the first workout, by week and then by month', () => {
    const short = period({ 1: bench(), 40: bench() }, ALL_WEEKS);
    expect(short).toMatchObject({ from: dayAgo(40), monthly: false, barsInView: 6 });
    const long = period({ 1: bench(), 400: bench() }, ALL_WEEKS);
    expect(long.monthly).toBe(true);
    expect(long.bars[0]).toMatchObject({ from: '2025-11-01', to: '2025-11-30', workoutCount: 1 });
    expect(long.bars).toHaveLength(14);
    // The month under way ends today, so opening it asks History for no days to come.
    expect(long.bars[13]).toMatchObject({ from: '2026-12-01', to: '2026-12-26', workoutCount: 1 });
  });

  it('draws the same weeks for 4 and 12, and only shows fewer of them', () => {
    const log = every(4, 150, 1, bench);
    const four = period(log, 4);
    const twelve = period(log, 12);
    expect(four.bars).toEqual(twelve.bars);
    expect([four.barsInView, twelve.barsInView]).toEqual([4, 12]);
  });

  it('knows the longest run of weeks and when it ended', () => {
    const weeks = (list) => Object.fromEntries(list.map((week) => [week * 7 + 1, bench()]));
    expect(period(weeks([0, 1, 5, 6, 7, 20]), 4).longestStreak).toEqual({ weeks: 3, end: dayAgo(5 * 7 - 1) });
  });

  it('has nothing to say about nobody', () => {
    expect(period({}, 12)).toMatchObject({ firstWorkout: null, lastWorkout: null, totals: { workoutCount: 0 } });
  });
});
