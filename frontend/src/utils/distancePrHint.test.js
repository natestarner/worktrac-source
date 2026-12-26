import { describe, expect, it } from 'vitest';
import { bestInUnit, distancePrHint } from './distancePrHint';

const set = (distance, durationSeconds, distanceUnit = 'mi') => ({ distance, durationSeconds, distanceUnit });
const bests = { longestDistance: set(4.2, 2235), bestPace: set(3.2, 1674) };
const text = (draft, b = bests, style = 'pace') => distancePrHint(draft, b, style)?.text ?? null;

describe('distancePrHint', () => {
  it('counts the taps left to the longest distance, and says so once it is there', () => {
    expect(text(set(4.1, 2190))).toBe('0.2 mi farther for a Longest distance PR');
    // A tie is not a record.
    expect(text(set(4.2, 2300))).toBe('0.1 mi farther for a Longest distance PR');
    expect(text(set(4.3, 2400))).toBe('This would be a Longest distance PR');
  });

  it('counts the seconds left to the best pace', () => {
    // 3.2 mi in 27:54 is 8:43 a mile, so 3.2 again in 28:05 is 12 seconds short of beating it.
    expect(text(set(3.2, 1685))).toBe('0:12 faster for a Best pace PR');
    expect(distancePrHint(set(3.2, 1673), bests, 'pace')).toMatchObject({ arrived: true, type: 'bestPace' });
  });

  it('calls it speed on a bike', () => {
    expect(text(set(3.2, 1600), bests, 'speed')).toBe('This would be a Best speed PR');
  });

  it('compares miles with kilometers fairly', () => {
    expect(text(set(6.8, 2400, 'km'))).toBe('This would be a Longest distance PR');
    expect(text(set(6.7, 2400, 'km'))).toBe('0.1 km farther for a Longest distance PR');
  });

  it('stays quiet when a record is out of reach, or there is none', () => {
    expect(text(set(1.5, 1200))).toBeNull();
    expect(text(set(0.5, 100))).toBeNull(); // fast, but too short to count
    expect(text(set(3, 1500), { longestDistance: null, bestPace: null })).toBeNull();
    expect(text(set(null, 1500))).toBeNull();
    expect(text(set(4.3, null))).toBeNull();
  });
});

it('shows a record in the unit being logged', () => {
  expect(bestInUnit(set(5, 1500, 'km'), 'mi')).toEqual(set(3.11, 1500));
  expect(bestInUnit(bests.bestPace, 'mi')).toBe(bests.bestPace);
  expect(bestInUnit(null, 'mi')).toBeNull();
});
