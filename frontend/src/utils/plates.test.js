import { describe, expect, it } from 'vitest';
import { PLATE_SIZES, defaultBarWeight, defaultPairs, loadBar, usesBarByDefault } from './plates';

const lb = (weight, options) => loadBar(weight, { unit: 'lb', bar: 45, ...options });
const kg = (weight, options) => loadBar(weight, { unit: 'kg', bar: 20, ...options });
const pairs = (unit, owned) => ({ ...Object.fromEntries(PLATE_SIZES[unit].map((p) => [p, 0])), ...owned });

describe('loadBar', () => {
  it.each([
    [185, [45, 25]],
    [135, [45]],
    [130, [35, 5, 2.5]],
    [485, [45, 45, 45, 45, 35, 5]],
    [785, [45, 45, 45, 45, 45, 45, 45, 45, 10]],
  ])('%s lb on a 45 lb bar', (weight, plates) => {
    expect(lb(weight)).toEqual({ status: 'exact', plates, total: weight });
  });

  it('loads kilo plates down to the quarter kilo', () => {
    expect(kg(82.5)).toEqual({ status: 'exact', plates: [25, 5, 1.25], total: 82.5 });
  });

  it('starts with the heaviest plate, even when that takes one more', () => {
    expect(lb(165).plates).toEqual([45, 10, 5]);
  });

  it('leaves the 55 out until the household has one', () => {
    expect(lb(155).plates).toEqual([45, 10]);
    expect(lb(155, { pairs: { ...defaultPairs('lb'), 55: 1 } }).plates).toEqual([55]);
  });

  it('gives the closest weight when the plates cannot make it, and the lighter of two as near', () => {
    expect(lb(187)).toEqual({ status: 'closest', plates: [45, 25], total: 185 });
    expect(lb(188)).toMatchObject({ status: 'closest', total: 190 });
    expect(lb(187.5)).toMatchObject({ status: 'closest', total: 185 });
  });

  it('uses only the pairs a home gym has', () => {
    const home = pairs('lb', { 45: 1, 25: 2, 10: 2 });
    expect(lb(225, { pairs: home })).toEqual({ status: 'exact', plates: [45, 25, 10, 10], total: 225 });
    expect(lb(500, { pairs: home })).toEqual({ status: 'closest', plates: [45, 25, 25, 10, 10], total: 275 });
  });

  it('skips a heavy plate that leaves a gap the rest cannot fill', () => {
    // 60 a side: 45 leaves 15, which these cannot make.
    expect(lb(165, { pairs: pairs('lb', { 45: 1, 35: 1, 25: 1 }) }).plates).toEqual([35, 25]);
  });

  it('is just the bar at its own weight, and only the closest for anything it cannot make', () => {
    expect(lb(45)).toEqual({ status: 'bar', plates: [], total: 45 });
    expect(lb(47)).toEqual({ status: 'closest', plates: [], total: 45 });
    expect(lb(185, { pairs: pairs('lb', {}) })).toEqual({ status: 'closest', plates: [], total: 45 });
  });

  it('shows nothing below the bar or without a number', () => {
    expect(lb(40).status).toBe('under');
    expect(lb('').status).toBe('under');
    expect(lb(undefined).status).toBe('under');
  });

  it('works with any bar', () => {
    expect(lb(53, { bar: 33 })).toEqual({ status: 'exact', plates: [10], total: 53 });
    expect(lb(90, { bar: 0 })).toEqual({ status: 'exact', plates: [45], total: 90 });
  });

  it('always adds up to what it says, for every weight a gym bar can hold', () => {
    for (let weight = 45; weight <= 1000; weight += 0.5) {
      const { plates, total, status } = lb(weight);
      expect(45 + 2 * plates.reduce((a, b) => a + b, 0)).toBe(total);
      expect(Math.abs(total - weight)).toBeLessThanOrEqual(2.5);
      if (weight % 5 === 0) expect(status).toBe(weight === 45 ? 'bar' : 'exact');
    }
  });
});

describe('which exercises have a bar, and which bar', () => {
  it.each(['Barbell Bench Press', 'EZ-Bar Curl', 'Trap Bar Deadlift', 'Romanian Deadlift'])('%s does', (name) => {
    expect(usesBarByDefault({ name, loadType: 'external' })).toBe(true);
  });

  it.each(['Dumbbell Bench Press', 'Smith Machine Squat', 'T-Bar Row', 'Landmine Press', 'Cable Row'])('%s does not', (name) => {
    expect(usesBarByDefault({ name, loadType: 'external' })).toBe(false);
  });

  it('knows an EZ bar and a trap bar from an ordinary one', () => {
    expect(defaultBarWeight({ name: 'EZ-Bar Curl' }, 'lb')).toBe(25);
    expect(defaultBarWeight({ name: 'Trap Bar Deadlift' }, 'kg')).toBe(25);
    expect(defaultBarWeight({ name: 'Barbell Row' }, 'lb')).toBe(45);
  });
});
