import { describe, expect, it } from 'vitest';
import { formatRunLength, nthTimeOf, ordinal, routineLineFor, secondsBetween, timesDoneLabel } from './routineRuns';

describe('routineRuns', () => {
  it('says how often a routine has been done, and nothing for never', () => {
    expect(timesDoneLabel(0)).toBeNull();
    expect(timesDoneLabel(undefined)).toBeNull();
    expect(timesDoneLabel(1)).toBe('Done once');
    expect(timesDoneLabel(6)).toBe('Done 6 times');
  });

  it('writes ordinals, teens included', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th',
    ]);
  });

  it('formats a run length, never as nothing', () => {
    expect(formatRunLength(null)).toBeNull();
    expect(formatRunLength(0)).toBeNull();
    expect(formatRunLength(20)).toBe('1 min');
    expect(formatRunLength(52 * 60)).toBe('52 min');
    expect(formatRunLength(65 * 60)).toBe('1 h 5 min');
    expect(formatRunLength(120 * 60)).toBe('2 h');
  });

  it('measures between two instants', () => {
    expect(secondsBetween('2026-12-04T10:00:00Z', '2026-12-04T10:52:00Z')).toBe(3120);
    expect(secondsBetween('2026-12-04T10:00:00Z', null)).toBeNull();
    expect(secondsBetween('2026-12-04T10:00:00Z', '2026-12-04T09:00:00Z')).toBeNull();
  });

  // The server counts a run once a set of it lands; the list says whether this one is in it.
  it('counts this run once, whether or not the list has it yet', () => {
    expect(nthTimeOf({ timesDone: 5, lastRunKey: 'older' }, 'now')).toBe(6);
    expect(nthTimeOf({ timesDone: 6, lastRunKey: 'now' }, 'now')).toBe(6);
    expect(nthTimeOf({ timesDone: 0, lastRunKey: null }, 'now')).toBe(1);
    // Older cached lists carry neither field.
    expect(nthTimeOf({}, 'now')).toBe(1);
    expect(nthTimeOf(undefined, 'now')).toBeNull();
  });

  it("writes History's routine line, without a length while the workout runs", () => {
    expect(routineLineFor({ routineName: 'Push Day', startedAt: '2026-12-04T10:00:00Z', endedAt: '2026-12-04T10:52:00Z' })).toBe(
      'Push Day · 52 min',
    );
    expect(routineLineFor({ routineName: 'Push Day', startedAt: '2026-12-04T10:00:00Z', endedAt: null })).toBe('Push Day');
    expect(routineLineFor({ routineName: null, startedAt: 'x', endedAt: 'y' })).toBeNull();
    // History cached by a build before routine names.
    expect(routineLineFor({ startedAt: 'x', endedAt: 'y' })).toBeNull();
  });
});
