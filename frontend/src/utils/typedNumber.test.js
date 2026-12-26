import { describe, expect, it } from 'vitest';
import { refusedReason, typedNumber } from './typedNumber';

describe('what a number box takes', () => {
  it.each([
    ['1,250', 1250],
    ['1,250.5', 1250.5],
    ['9,999.99', 9999.99],
    ['62,5', 62.5],
    ['62.25', 62.25],
    ['1,25', 1.25],
    ['.5', 0.5],
    ['12.', 12],
    ['135', 135],
  ])('reads a weight of %s as %s', (text, value) => {
    // Every step on the way there is allowed too, or it could not be typed.
    for (let i = 1; i <= text.length; i += 1) expect(refusedReason(text.slice(0, i)), text.slice(0, i)).toBeNull();
    expect(typedNumber(text)).toBe(value);
  });

  it.each(['', '.', ',', ' '])('holds no number in %j', (text) => {
    expect(refusedReason(text)).toBeNull();
    expect(typedNumber(text)).toBeNull();
  });

  it.each([
    ['12a', 'Numbers only'],
    ['-50', 'Numbers only'],
    ['1e5', 'Numbers only'],
    ['185 lb', 'Numbers only'],
    ['1.250,5', 'Numbers only'],
    ['62.125', 'Up to 2 decimals'],
    ['1250,500', 'Up to 2 decimals'],
    ['0,125', 'Up to 2 decimals'],
  ])('refuses a weight of %s: %s', (text, reason) => {
    expect(refusedReason(text)).toBe(reason);
  });

  it.each([
    ['5.5', 'Whole numbers only'],
    ['5,', 'Whole numbers only'],
    ['-9', 'Numbers only'],
    ['1000', 'Up to 999'],
  ])('refuses %s reps: %s', (text, reason) => {
    expect(refusedReason(text, { whole: true })).toBe(reason);
  });

  it('takes reps up to 999', () => {
    expect(refusedReason('999', { whole: true })).toBeNull();
    expect(refusedReason('0', { whole: true })).toBeNull();
  });
});
