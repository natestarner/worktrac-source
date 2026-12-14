import { describe, expect, it } from 'vitest';
import { endFieldValue, endIsoFor, endsNextDay } from './sessionTimes';

// Built from local times, so the tests read the same in any time zone the suite runs in.
const at = (y, mo, d, h, mi, s = 0) => new Date(y, mo - 1, d, h, mi, s, 0).toISOString();

describe('endIsoFor', () => {
  const start = at(2026, 6, 10, 18, 0);

  it('reads a later time as the same day', () => {
    expect(endIsoFor(start, '19:10')).toBe(at(2026, 6, 10, 19, 10));
  });

  it('reads an earlier time as the next day, so a workout can run past midnight', () => {
    expect(endIsoFor(at(2026, 6, 10, 23, 30), '00:40')).toBe(at(2026, 6, 11, 0, 40));
  });

  it('reads an empty field as no length: the end is the start', () => {
    expect(endIsoFor(start, '')).toBe(start);
  });

  it("reads the start's own minute as the start, never a day later, even when the start has seconds", () => {
    const withSeconds = at(2026, 6, 10, 18, 0, 37);
    expect(endIsoFor(withSeconds, '18:00')).toBe(withSeconds);
    expect(endIsoFor(withSeconds, '18:01')).toBe(at(2026, 6, 10, 18, 1));
  });

  it('is null for something that is not a time', () => {
    expect(endIsoFor(start, 'later')).toBeNull();
    expect(endIsoFor(start, undefined)).toBeNull();
  });
});

describe('endFieldValue and endsNextDay', () => {
  it('shows the end time of a workout with a length', () => {
    const session = { startedAt: at(2026, 6, 10, 18, 0), endedAt: at(2026, 6, 10, 19, 5) };
    expect(endFieldValue(session)).toBe('19:05');
    expect(endsNextDay(session)).toBe(false);
  });

  it('shows nothing for a past workout with no length, or one still going', () => {
    const start = at(2026, 6, 10, 18, 0);
    expect(endFieldValue({ startedAt: start, endedAt: start })).toBe('');
    expect(endFieldValue({ startedAt: start, endedAt: null })).toBe('');
    expect(endsNextDay({ startedAt: start, endedAt: null })).toBe(false);
  });

  it('says when the end is on the next day', () => {
    expect(endsNextDay({ startedAt: at(2026, 6, 10, 23, 30), endedAt: at(2026, 6, 11, 0, 40) })).toBe(true);
  });
});
