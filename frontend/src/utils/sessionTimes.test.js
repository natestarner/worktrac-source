import { describe, expect, it } from 'vitest';
import { endFieldValue, endIsoFor, endProblem, endsNextDay, startProblem } from './sessionTimes';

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

  it('reads an earlier time as the next day up to 12 hours, and no further', () => {
    expect(endIsoFor(start, '06:00')).toBe(at(2026, 6, 11, 6, 0)); // exactly 12 hours
    // A few minutes before the start is a slip, not a 23-hour workout: it stays that day, an end
    // before the start, which the server refuses with "A workout can't end before it starts."
    expect(endIsoFor(start, '17:50')).toBe(at(2026, 6, 10, 17, 50));
    expect(endIsoFor(start, '06:01')).toBe(at(2026, 6, 10, 6, 1));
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

describe('startProblem and endProblem (the server refusals, caught before sending)', () => {
  const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).toISOString();
  const now = new Date(2026, 5, 11, 12, 0).getTime();
  const session = { startedAt: at(2026, 6, 10, 18, 0), endedAt: at(2026, 6, 10, 19, 0) };

  it('passes an ordinary end and start', () => {
    expect(endProblem(session, at(2026, 6, 10, 19, 30), now)).toBeNull();
    expect(startProblem(session, at(2026, 6, 10, 17, 0), now)).toBeNull();
  });

  it('names each refusal the server would make', () => {
    expect(endProblem(session, at(2026, 6, 10, 17, 0), now)).toBe("A workout can't end before it starts.");
    expect(endProblem(session, at(2026, 6, 11, 12, 30), now)).toBe("A workout can't end in the future.");
    expect(endProblem({ ...session, startedAt: at(2026, 6, 9, 10, 0) }, at(2026, 6, 10, 11, 0), now))
      .toBe("A workout can't be longer than 24 hours.");
    expect(startProblem(session, at(2026, 6, 11, 13, 0), now)).toBe("A workout can't start in the future.");
  });

  // A move keeps the workout's length, so a start that is fine can still carry the end past now.
  it('refuses a start whose moved end would be in the future', () => {
    expect(startProblem(session, at(2026, 6, 11, 11, 30), now)).toBe("A workout can't end in the future.");
    expect(startProblem({ ...session, endedAt: null }, at(2026, 6, 11, 11, 30), now)).toBeNull();
  });
});
