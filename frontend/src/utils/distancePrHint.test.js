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

  // Five in a hundred of these said one second too few, and "0:00 faster" to someone level with their best.
  it('says exactly how many seconds beat it, whatever the numbers', () => {
    const far = (s) => ({ longestDistance: { ...s, distance: s.distance * 9 }, bestPace: s });
    expect(text(set(2980, 1010, 'm'), far(set(2980, 1010, 'm')))).toBe('0:01 faster for a Best pace PR');
    for (let distance = 100; distance < 1300; distance += 7) {
      for (const seconds of [366, 1500, 1988]) {
        const best = set(distance / 100, seconds, 'km');
        expect(text(set(distance / 100, seconds + 5, 'km'), far(best)), `${distance / 100} km in ${seconds}`).toBe('0:06 faster for a Best pace PR');
      }
    }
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
