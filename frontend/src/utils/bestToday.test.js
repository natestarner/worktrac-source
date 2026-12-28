import { describe, expect, it } from 'vitest';
import { bestTodayHint } from './bestToday';

const set = (weight, reps) => ({ weight, reps, durationSeconds: null, unit: 'lb' });
const hold = (durationSeconds) => ({ weight: 0, reps: 0, durationSeconds, unit: 'lb' });
const text = (draft, sets) => bestTodayHint(draft, sets)?.text ?? null;

describe('bestTodayHint', () => {
  it('says nothing before there is a set to compare with', () => {
    expect(text(set(95, 8), [])).toBeNull();
  });

  it('names the last set as the best so far, only while its numbers are still up', () => {
    const sets = [set(95, 8), set(115, 8)];
    expect(text(set(115, 8), sets)).toBe('Best so far today');
    expect(text(set(110, 8), sets)).toBeNull();
    expect(text(set(120, 8), sets)).toBe('This would be your best today');
  });

  it('is news only: not for a lone set, nor for one that ties or falls short', () => {
    expect(text(set(95, 8), [set(95, 8)])).toBeNull();
    expect(text(set(95, 8), [set(95, 8), set(95, 8)])).toBeNull();
    expect(text(set(95, 8), [set(115, 8), set(95, 8)])).toBeNull();
  });

  it('does not count a heavier single under a better set', () => {
    expect(text(set(120, 1), [set(115, 8)])).toBeNull();
  });

  it('reads reps at bodyweight and time on a hold', () => {
    expect(text(set(0, 12), [set(0, 10), set(0, 12)])).toBe('Best so far today');
    expect(text(hold(61), [hold(60)])).toBe('This would be your best today');
  });
});
