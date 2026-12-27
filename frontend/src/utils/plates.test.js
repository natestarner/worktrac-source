import { describe, expect, it } from 'vitest';
import {
  barWeightFor,
  canLoadPlates,
  CHANGE_SIZES,
  defaultBarWeight,
  defaultPairs,
  householdPairs,
  loadBar,
  MAX_PAIRS,
  PLATE_SIZES,
  platesForWeight,
  showsPlates,
  usesBarByDefault,
} from './plates';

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

  it('makes the small steps with change plates, once there are some', () => {
    const own = { ...defaultPairs('lb'), 1.25: 1, 1: 1, 0.75: 1, 0.5: 1, 0.25: 1 };
    expect(lb(187.5)).toMatchObject({ status: 'closest' });
    expect(lb(187.5, { pairs: own })).toEqual({ status: 'exact', plates: [45, 25, 1.25], total: 187.5 });
    expect(lb(136, { pairs: own })).toEqual({ status: 'exact', plates: [45, 0.5], total: 136 });
    expect(lb(138, { pairs: own })).toEqual({ status: 'exact', plates: [45, 1.25, 0.25], total: 138 });
    for (let weight = 45; weight <= 1000; weight += 0.5) expect(lb(weight, { pairs: own }).total).toBe(weight);
    expect(kg(61, { pairs: { ...defaultPairs('kg'), 0.5: 1 } })).toEqual({ status: 'exact', plates: [20, 0.5], total: 61 });
  });

  it('is quick with the longest list on the heaviest weight there can be', () => {
    const all = Object.fromEntries([...PLATE_SIZES.lb, ...CHANGE_SIZES.lb].map((p) => [p, MAX_PAIRS]));
    expect(lb(9999.99, { pairs: all })).toMatchObject({ status: 'closest' });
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

describe('what How-to shows for a weight', () => {
  const BENCH = { name: 'Barbell Bench Press', trackingType: 'strength', loadType: 'external' };
  const PRESS = { name: 'Leg Press', trackingType: 'strength', loadType: 'external', showPlates: true };
  const text = (weight, exercise = BENCH, unit = 'lb', account = null) => platesForWeight(weight, { exercise, unit, account })?.text;

  it('says the total and the bar', () => {
    expect(platesForWeight(185, { exercise: BENCH, unit: 'lb', account: null })).toEqual({
      title: 'Load the bar',
      text: 'Each side · 185 lb with your 45 lb bar',
      plates: [45, 25],
      unit: 'lb',
    });
    expect(text(102.5, BENCH, 'kg')).toBe('Each side · 102.5 kg with your 20 kg bar');
  });

  it('says the closest weight when the plates can’t make it, and just the bar at the bar’s weight', () => {
    expect(text(187)).toBe('Each side · 185 lb, the closest to 187 your plates can make');
    expect(text(47)).toBe('Just your 45 lb bar, the closest to 47 your plates can make');
    expect(text(45)).toBe('Just your 45 lb bar');
    expect(text(40)).toBeUndefined();
    expect(text(0)).toBeUndefined();
  });

  it('uses the household’s own plates, for the unit they are in', () => {
    const account = { plates: { lb: { 45: 1, 10: 2 } } };
    expect(platesForWeight(225, { exercise: BENCH, unit: 'lb', account }).plates).toEqual([45, 10, 10]);
    expect(text(225, BENCH, 'lb', account)).toBe('Each side · 175 lb, the closest to 225 your plates can make');
    expect(platesForWeight(100, { exercise: BENCH, unit: 'kg', account }).plates).toEqual([25, 15]);
  });

  it('adds the household’s change plates to a full gym set, or to its own', () => {
    const gym = { plates: { lb: { 0.5: 1 } } };
    expect(householdPairs(gym, 'lb')).toBeNull();
    expect(platesForWeight(226, { exercise: BENCH, unit: 'lb', account: gym }).plates).toEqual([45, 45, 0.5]);
    const home = { plates: { lb: { 45: 1, 0.5: 1 } } };
    expect(platesForWeight(136, { exercise: BENCH, unit: 'lb', account: home }).plates).toEqual([45, 0.5]);
  });

  it('loads any bar', () => {
    expect(text(133, { ...BENCH, barWeight: 33, barUnit: 'lb' })).toBe('Each side · 133 lb with your 33 lb bar');
    expect(text(134, { ...BENCH, barWeight: 44, barUnit: 'lb' })).toBe('Each side · 134 lb with your 44 lb bar');
  });

  it('uses the person’s own bar, and a bar entered in the other unit is the one it stands for', () => {
    expect(text(65, { ...BENCH, barWeight: '15.00', barUnit: 'lb' })).toBe('Each side · 65 lb with your 15 lb bar');
    expect(barWeightFor({ ...BENCH, barWeight: 45, barUnit: 'lb' }, 'kg')).toBe(20);
    expect(barWeightFor({ ...BENCH, barWeight: 15, barUnit: 'kg' }, 'lb')).toBe(35);
  });

  it('counts an empty machine only once somebody says what it weighs', () => {
    expect(text(180, PRESS)).toBe('Each side · 180 lb');
    expect(text(225, { ...PRESS, barWeight: 45, barUnit: 'lb' })).toBe('Each side · 225 lb, counting the machine’s 45 lb');
    expect(text(45, { ...PRESS, barWeight: 45, barUnit: 'lb' })).toBe('Just the machine');
    expect(text(0, PRESS)).toBeUndefined();
  });

  it('follows the switch over the exercise, and never where no plates can go', () => {
    expect(showsPlates(BENCH)).toBe(true);
    expect(showsPlates({ ...BENCH, showPlates: false })).toBe(false);
    expect(showsPlates({ ...PRESS, showPlates: null })).toBe(false);
    expect(showsPlates({ ...BENCH, name: 'Dumbbell Bench Press', showPlates: true })).toBe(false);
    expect(canLoadPlates({ ...BENCH, name: 'Landmine Press' })).toBe(false);
    expect(canLoadPlates({ ...BENCH, trackingType: 'duration' })).toBe(false);
    expect(canLoadPlates({ ...BENCH, name: 'My Curl' })).toBe(true);
  });
});
