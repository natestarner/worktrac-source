import { describe, expect, it } from 'vitest';
import { formatActiveTime } from './activeTime';

describe('formatActiveTime', () => {
  it('says seconds under a minute, so one short hold is not rounded up to a minute', () => {
    expect(formatActiveTime(0)).toBe('0 sec');
    expect(formatActiveTime(45)).toBe('45 sec');
    expect(formatActiveTime(59)).toBe('59 sec');
  });

  it('says whole minutes under an hour', () => {
    expect(formatActiveTime(60)).toBe('1 min');
    expect(formatActiveTime(1560)).toBe('26 min');
    expect(formatActiveTime(89)).toBe('1 min');
    expect(formatActiveTime(90)).toBe('2 min');
  });

  it('says hours and minutes past an hour', () => {
    expect(formatActiveTime(3600)).toBe('1 hr');
    expect(formatActiveTime(3600 + 12 * 60)).toBe('1 hr 12 min');
    expect(formatActiveTime(3599)).toBe('1 hr'); // 59.98 min rounds to the hour
  });

  it('reads a missing value as no time rather than NaN', () => {
    expect(formatActiveTime(undefined)).toBe('0 sec');
    expect(formatActiveTime(null)).toBe('0 sec');
  });
});
