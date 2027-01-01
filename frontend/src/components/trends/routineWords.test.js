import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, ZONE, digestsOf, every, hold, lift } from '../../test/trendsHistory';

// The words leave the year off only within this year, so today is pinned.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => vi.useRealTimers());
import { exercisesInPeriod } from '../../utils/exerciseProgress';
import { trendsPeriod } from '../../utils/trendsPeriod';
import { lastText, routineComparison, timesText, upCount, withWords } from './routineWords';

const bench = () => ({ 1: [lift(135, 5)] });
// The line under the count, for a routine done on these days.
const line = (log, { weeks = 12, windowStart = null } = {}) =>
  routineComparison(trendsPeriod(digestsOf(log), { weeks, zone: ZONE, now: NOW, windowStart }), { timesHere: Object.keys(log).length, windowStart });

describe('the words for a routine over time', () => {
  it('counts in words where there is one', () => {
    expect([1, 2, 3].map(timesText)).toEqual(['Once', 'Twice', '3 times']);
  });

  it('says when it was last done', () => {
    const now = new Date(NOW);
    const routine = { exercises: [{ exerciseId: 1 }, { exerciseId: 3 }] };
    const time = (ago, ...ids) => ({ startedAt: new Date(NOW - ago).toISOString(), entries: ids.map((exerciseId) => ({ exerciseId, sets: [lift(135, 5)] })) });
    expect(lastText({ routine, inPeriod: [time(36e5, 1, 3)] }, now)).toBe('done today');
    expect(lastText({ routine, inPeriod: [time(36e5, 1)] }, now)).toBe('started today');
    expect(lastText({ routine: null, inPeriod: [time(36e5, 1)] }, now)).toBe('done today');
    expect(lastText({ routine, inPeriod: [time(3 * 864e5, 1)] }, now)).toMatch(/^last /);
  });

  it('compares with the time before only when it was already being done then', () => {
    expect(line(every(7, 160, 5, bench)).rest).toMatch(/the 12 weeks/);
    expect(line({ 1: bench(), 8: bench(), 15: bench() })).toEqual({ rest: 'Since Dec 11' });
  });

  it('gives a pace over everything', () => {
    expect(line(every(7, 160, 5, bench), { weeks: 260 }).rest).toBe('About once a week');
    expect(line(every(14, 160, 5, bench), { weeks: 260 }).rest).toMatch(/a month$/);
  });

  it('says from when to when for one no longer done, never a pace', () => {
    expect(line(every(7, 160, 100, bench), { weeks: 260 }).rest).toMatch(/ to /);
  });

  it('never calls a time the first on Free, where earlier ones may be hidden', () => {
    expect(line({ 1: bench() })).toEqual({ rest: 'Do it again to see what changes' });
    expect(line({ 1: bench() }, { windowStart: '2026-09-27' })).toBeNull();
    expect(line({ 1: bench(), 8: bench() }, { windowStart: '2026-09-27' })).toBeNull();
  });
});

describe('how many exercises are up', () => {
  const rows = (log, change = (e) => e) =>
    withWords(exercisesInPeriod(digestsOf(log), { weeks: 12, zone: ZONE, now: NOW }).map((e) => change({ ...e, current: true, clocked: false })), 'lb', new Map());

  it('judges only what has been done twice', () => {
    expect(upCount(rows({ 1: { 1: [lift(145, 5)], 3: [lift(0, 9)] }, 8: { 1: [lift(135, 5)] } }))).toEqual({ up: 1, of: 1 });
  });

  it('leaves out one no longer in the routine, and says nothing when none is up', () => {
    const log = { 1: { 1: [lift(145, 5)] }, 8: { 1: [lift(135, 5)] } };
    expect(upCount(rows(log, (e) => ({ ...e, current: false })))).toBeNull();
    expect(upCount(rows({ 1: { 1: [lift(125, 5)] }, 8: { 1: [lift(135, 5)] } }))).toBeNull();
  });

  it('never calls a hold the clock ended an improvement', () => {
    const [plank] = rows({ 1: { 4: [hold(60)] }, 8: { 4: [hold(40)] } }, (e) => ({ ...e, clocked: true }));
    expect(plank.words).toMatchObject({ series: [], text: '1:00 last time' });
    expect(upCount([plank])).toBeNull();
  });
});
