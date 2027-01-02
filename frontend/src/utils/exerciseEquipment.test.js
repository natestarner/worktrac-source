import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EQUIPMENT, emptyWeightHint, exerciseEquipment, namedLibraryExercises } from './exerciseEquipment';

const kind = (name, extra = {}) => exerciseEquipment({ name, ...extra });

describe('exerciseEquipment', () => {
  it('reads the equipment a name says', () => {
    expect(kind('Barbell Bench Press')).toBe('barbell');
    expect(kind('EZ-Bar Curl')).toBe('barbell');
    expect(kind('Trap Bar Deadlift')).toBe('barbell');
    expect(kind('Dumbbell Bench Press')).toBe('dumbbell');
    expect(kind('Kettlebell Swing')).toBe('kettlebell');
    expect(kind('Cable Fly')).toBe('cable');
    expect(kind('Lat Pulldown')).toBe('cable');
    expect(kind('Leg Press')).toBe('machine');
    expect(kind('Banded Glute Bridge')).toBe('band');
  });

  it('puts the more specific equipment first', () => {
    // A Smith machine holds a bar, and is a machine.
    expect(kind('Smith Machine Bench Press')).toBe('machine');
    expect(kind('Decline Smith Machine Bench Press')).toBe('machine');
  });

  it('matches whole words only', () => {
    expect(kind('Bar Hang', { loadType: 'bodyweight' })).toBe('bodyweight');
    expect(kind('Bandit Row')).toBe('other');
  });

  it('knows the library exercises whose names do not say', () => {
    expect(kind('Hammer Curl')).toBe('dumbbell');
    expect(kind('Romanian Deadlift')).toBe('barbell');
    expect(kind("Farmer's Carry")).toBe('dumbbell');
    expect(kind('Leg Extension')).toBe('machine');
    expect(kind('Face Pull')).toBe('cable');
  });

  it('calls an exercise with no equipment named bodyweight when it is one, else other', () => {
    expect(kind('Pull-Up', { loadType: 'bodyweight' })).toBe('bodyweight');
    expect(kind('Run', { trackingType: 'duration' })).toBe('bodyweight');
    expect(kind('Zorp Mystery Lift')).toBe('other');
    expect(kind(undefined)).toBe('other');
  });

  it('offers every answer it can give as a chip', () => {
    const ids = new Set(EQUIPMENT.map((e) => e.id));
    for (const name of ['Barbell Row', 'Dumbbell Row', 'Kettlebell Row', 'Cable Row', 'Rowing Machine', 'Band Row', 'Zorp']) {
      expect(ids.has(kind(name))).toBe(true);
    }
    expect(ids.has(kind('Push-Up', { loadType: 'bodyweight' }))).toBe(true);
  });

  // Each name in the by-name list is a library exercise; a library rename would leave its entry
  // matching nothing. Every library exercise has a picture named for it, so the pictures are the list.
  it('names only library exercises in its by-name list', () => {
    const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/exercise-images');
    const keys = new Set(readdirSync(dir).map((f) => f.replace(/\.webp$/, '')));
    const missing = namedLibraryExercises().filter((words) => !keys.has(words.replace(/ /g, '-')));
    expect(missing).toEqual([]);
  });
});

it('explains an empty weight only with what makes sense for that exercise', () => {
  const hint = (name, loadType = 'external') => emptyWeightHint({ name, loadType });
  expect(hint('Barbell Back Squat')).toBe('Count the bar too');
  expect(hint('Dumbbell Bench Press')).toBe('The weight of one dumbbell');
  expect(hint('Hammer Curl')).toBe('The weight of one dumbbell');
  expect(hint('Leg Press')).toBeNull();
  expect(hint('Zorp Mystery Lift')).toBe('Enter 0 for bodyweight');
  expect(hint('Assisted Pull-Up Machine', 'assisted')).toBe('Enter 0 for no help');
});
