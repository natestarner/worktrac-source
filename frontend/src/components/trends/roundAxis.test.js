import { describe, expect, it } from 'vitest';
import { MAX_AXIS_STEPS, roundAxis } from './roundAxis';

describe('roundAxis', () => {
  it.each([
    [9, [0, 5, 10]],
    [10, [0, 5, 10]],
    [7, [0, 2, 4, 6, 8]],
    [3, [0, 1, 2, 3]],
    [1, [0, 1]],
    [48, [0, 20, 40, 60]],
    [90, [0, 25, 50, 75, 100]],
    [2400, [0, 1000, 2000, 3000]],
  ])('%s -> %j', (max, ticks) => {
    expect(roundAxis(max).ticks).toEqual(ticks);
    expect(roundAxis(max).top).toBe(ticks[ticks.length - 1]);
  });

  it('keeps a 0-4 scale for an empty range', () => {
    expect(roundAxis(0)).toEqual({ top: 4, ticks: [0, 1, 2, 3, 4] });
  });

  it('never steps by a fraction, never draws more than five labels, and always reaches the max', () => {
    for (let max = 0.5; max <= 5000; max += max < 50 ? 0.5 : 37) {
      const { top, ticks } = roundAxis(max);
      expect(ticks.length - 1).toBeLessThanOrEqual(MAX_AXIS_STEPS);
      expect(top).toBeGreaterThanOrEqual(max);
      ticks.forEach((t) => expect(Number.isInteger(t)).toBe(true));
    }
  });
});
