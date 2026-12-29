import { describe, expect, it } from 'vitest';
import { NOW, ZONE, dayAgo, digestsOf, every, lift } from '../test/trendsHistory';
import { widgetWeek } from './widgetWeek';

// Today is Saturday Dec 26 2026; the week began on Monday, five days ago.
const week = (log, options) => widgetWeek(digestsOf(log), { zone: ZONE, now: NOW, ...options });
const bench = (weight = 100, more = {}) => ({ 1: [{ ...lift(weight, 10), ...more }, lift(weight, 10)] });

describe('widgetWeek', () => {
  it('has the days trained, the run of weeks, and this week’s sets', () => {
    expect(week({ 1: bench(), 5: bench(), 6: bench(), 12: bench() })).toEqual({
      days: [dayAgo(12), dayAgo(6), dayAgo(5), dayAgo(1)],
      lastWorkout: dayAgo(1),
      streak: 2,
      streakPlus: false,
      week: dayAgo(5),
      sets: 4,
      prs: 0,
    });
  });

  it('counts an exercise that beat its record this week once, and never a first try', () => {
    expect(week({ 1: bench(120), 3: bench(110), 10: bench(100) }).prs).toBe(1);
    expect(week({ 1: { 2: [lift(100, 10)] }, 10: bench(100) }).prs).toBe(0);
    expect(week({ 1: bench(100), 8: bench(120), 15: bench(100) }).prs).toBe(0);
  });

  it('leaves warm-ups out of the sets', () => {
    expect(week({ 1: bench(100, { warmup: true }) }).sets).toBe(1);
  });

  it('keeps 12 weeks of days, and the last workout however long ago', () => {
    const { days } = week(every(1, 200, 0, () => bench()));
    expect(days[0]).toBe(dayAgo(5 + 11 * 7));
    expect(week({ 200: bench() })).toMatchObject({ days: [], lastWorkout: dayAgo(200), streak: 0 });
  });

  it('says a run may be longer than Free can see', () => {
    const log = every(3, 89, 1, () => bench());
    expect(week(log, { windowStart: new Date(NOW - 90 * 864e5).toISOString(), hiddenSessions: 40 }).streakPlus).toBe(true);
  });

  it('knows somebody new', () => {
    expect(week({})).toMatchObject({ days: [], lastWorkout: null, streak: 0, sets: 0, prs: 0 });
  });
});
