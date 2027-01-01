import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, ZONE, digestsOf, every, hold, lift } from '../../test/trendsHistory';

// The words leave the year off only within this year, so today is pinned.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => vi.useRealTimers());
import { ALL_WEEKS, trendsPeriod } from '../../utils/trendsPeriod';
import { comparisonWords, periodWords, rangeOptions, streakWords } from './periodWords';
import { weeklyMetricSpec } from './weeklyMetrics';

const freeFloor = new Date(NOW - 90 * 864e5).toISOString();
const period = (log, weeks = 4) => trendsPeriod(digestsOf(log), { weeks, zone: ZONE, now: NOW });
const said = (log, metric = 'workouts', weeks) => {
  const { direction, amount, rest } = comparisonWords(period(log, weeks), weeklyMetricSpec(metric), 'lb');
  return [direction && { up: '↑', down: '↓' }[direction], amount, rest].filter(Boolean).join(' ');
};
const bench = (weight = 100) => ({ 1: [lift(weight, 10)] });

describe('the period in words', () => {
  it('names All by the first workout, and Free’s by its window', () => {
    expect(rangeOptions(null).map((o) => o.label)).toEqual(['4 weeks', '12 weeks', 'All']);
    expect(rangeOptions(freeFloor).map((o) => o.label)).toEqual(['4 weeks', '90 days']);
    expect(periodWords(period({ 1: bench() }), null)).toBe('last 4 weeks');
    expect(periodWords(period({ 1: bench(), 60: bench() }, ALL_WEEKS), null)).toBe('since Oct 2026');
    expect(periodWords(period({ 1: bench() }, ALL_WEEKS), freeFloor)).toBe('last 90 days');
  });
});

describe('the comparison', () => {
  const two = { 1: bench(120), 3: bench(120) };

  it('counts workouts, and gives weight and time as a percentage', () => {
    expect(said({ ...two, 30: bench(), 54: { 4: [hold(60)] }, 8: bench() })).toBe('↑ 1 more than the 4 weeks before');
    expect(said({ 1: bench(150), 54: bench() }, 'volume')).toBe('↑ 50% more than the 4 weeks before');
    expect(said({ 1: { 4: [hold(60)] }, 54: { 4: [hold(120)] } }, 'time')).toBe('↓ 50% less than the 4 weeks before');
  });

  it('says fewer as plainly as more', () => {
    expect(said({ 1: bench(), 30: bench(), 54: bench() })).toBe('↓ 1 fewer than the 4 weeks before');
  });

  it('has words for the same, for none before, and for none at all', () => {
    expect(said({ 1: bench(), 54: bench() })).toBe('Same as the 4 weeks before');
    expect(said({ 1: bench(), 90: bench() })).toBe('None in the 4 weeks before');
    expect(said({ 1: bench() }, 'time')).toBe('First workout Dec 25');
    expect(said({ 1: bench(), 20: bench() }, 'time')).toBe('None in this period');
  });

  it('gives an average when there is nothing fair to compare with', () => {
    expect(said(every(2, 25, 1, bench))).toBe('About 3 workouts a week');
  });
});

it('says a streak Free may be cutting short with a plus', () => {
  expect(streakWords({ currentStreakWeeks: 1 })).toBe('1 week in a row');
  expect(streakWords({ currentStreakWeeks: 13, streakMayBeLonger: true })).toBe('13+ weeks in a row');
});
