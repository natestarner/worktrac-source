import { describe, expect, it } from 'vitest';
import { closestExercises } from './exerciseMatch';

const lib = (name, aliases = []) => ({ name, aliases, isGlobal: true });
const catalog = [
  lib('Air Squat'),
  lib('Arnold Press'),
  lib('Barbell Back Squat', ['Back Squat', 'Squat']),
  lib('Barbell Bench Press', ['Bench Press']),
  lib('Barbell Front Squat'),
  lib('Barbell Overhead Press', ['OHP']),
  lib('Dumbbell Bench Press'),
  lib('Dumbbell Chest Fly'),
  lib('Cable Crunch'),
  lib('Kettlebell Swing'),
  lib('Leg Press'),
  lib('Paused Barbell Bench Press'),
  lib('Push-up'),
  { name: 'My Squat', isGlobal: false },
];
const closest = (name) => closestExercises(name, catalog, { limit: 1 })[0]?.name ?? null;

describe('closestExercises', () => {
  // The case it was written for: "Air Squat" won before equipment counted.
  it('uses the equipment to choose between exercises of the same movement', () => {
    expect(closest('Strict form barbell squat')).toBe('Barbell Back Squat');
    expect(closest('DB bench')).toBe('Dumbbell Bench Press');
    expect(closest('Paused bench press')).toBe('Paused Barbell Bench Press');
  });

  it('never matches on equipment or filler alone', () => {
    expect(closest('Cable Fly')).toBe('Dumbbell Chest Fly');
    expect(closest('Barbell')).toBeNull();
    expect(closest('Turkish get up')).toBeNull();
    expect(closest('Leg day')).toBeNull();
    expect(closest('')).toBeNull();
  });

  it('reads plurals, accents and other names', () => {
    expect(closest('kettlebell swings')).toBe('Kettlebell Swing');
    expect(closest('heavy OHP')).toBe('Barbell Overhead Press');
    expect(closest('Lég press')).toBe('Leg Press');
  });

  it('answers with library exercises only, best first, up to the limit', () => {
    const names = closestExercises('barbell squat', catalog, { limit: 3 }).map((e) => e.name);
    expect(names).toEqual(['Barbell Back Squat', 'Barbell Front Squat', 'Air Squat']);
    expect(closestExercises('squat', undefined)).toEqual([]);
  });
});
