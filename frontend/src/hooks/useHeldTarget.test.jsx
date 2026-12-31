import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useHeldTarget } from './useHeldTarget';

const target = (weight, reps) => ({ count: 3, sets: [{ targetWeight: weight, targetReps: reps }] });
const AT = { live: target(95, 8), place: 'run:bench:1', stepId: 4, settled: true, isAsked: () => false };
const at = (first = {}) => {
  const { result, rerender } = renderHook(({ live, ...rest }) => useHeldTarget(live, rest), { initialProps: { ...AT, ...first } });
  return (props) => {
    rerender({ ...AT, ...props });
    return result.current?.sets[0].targetWeight ?? null;
  };
};

// A trainer saved 100 × 5 while their client rested: Log set then saved 100 × 5, a set nobody lifted (Duet, 2026-12-31).
it('keeps the target of the set on screen when somebody changes the routine, until the next set', () => {
  const now = at();
  expect(now({ live: target(100, 5) })).toBe(95);
  expect(now({ live: target(100, 5), place: 'run:bench:2' })).toBe(100);
});

it('keeps it when the step, or the whole target, was taken out', () => {
  const now = at();
  expect(now({ live: null, stepId: null })).toBe(95);
  expect(now({ live: null })).toBe(95);
});

it('lets go once the routine is over, or another step is on screen', () => {
  expect(at()({ live: null, stepId: null, place: 'undefined:bench:1' })).toBeNull();
  expect(at()({ live: target(60, 12), stepId: 9 })).toBe(60);
});

it('takes what is still being fetched when the screen opens, then holds that', () => {
  const now = at({ settled: false });
  expect(now({ live: target(100, 5) })).toBe(100);
  expect(now({ live: target(120, 3) })).toBe(100);
});

it('takes a target that comes late, and one the person asked for here', () => {
  expect(at({ live: null })({ live: target(95, 8) })).toBe(95);
  const now = at();
  expect(now({ live: target(97.5, 8), isAsked: () => true })).toBe(97.5);
  expect(now({ live: target(100, 5) })).toBe(97.5);
});
