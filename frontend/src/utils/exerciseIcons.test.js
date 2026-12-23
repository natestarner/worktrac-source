import { describe, expect, it } from 'vitest';
import shared from '../../../shared/exercise-pictures/icons.json';
import { EXERCISE_ICONS } from './exerciseIcons';
import { exerciseIconOf, exerciseImageSources, exerciseImageSrc, hasExercisePicture } from './exerciseImage';

// The server refuses a key it doesn't know, so the two lists are held to one file
// (CustomExercisePictureTest checks the other side).
describe('EXERCISE_ICONS', () => {
  it('equals the shared list, in its order', () => {
    expect(shared.icons.length).toBeGreaterThan(5);
    expect(EXERCISE_ICONS).toEqual(shared.icons);
  });
});

describe('an icon as an exercise picture', () => {
  it('is never looked for as a file', () => {
    expect(exerciseImageSrc({ imageKey: 'icon-barbell' })).toBeNull();
    expect(exerciseImageSources({ imageKey: 'icon-barbell' }, { large: true })).toEqual([]);
    expect(exerciseIconOf({ imageKey: 'icon-barbell' }).name).toBe('Barbell');
    expect(exerciseIconOf({ imageKey: 'barbell-back-squat' })).toBeNull();
  });

  // An icon a newer server knows: no art here, so it is tried as a file, which fails to the dumbbell.
  it('that this build does not know is treated as a drawing', () => {
    expect(exerciseIconOf({ imageKey: 'icon-rower' })).toBeNull();
    expect(exerciseImageSrc({ imageKey: 'icon-rower' })).toMatch(/icon-rower\.webp$/);
  });

  it('counts as a picture unless it is initials', () => {
    expect(hasExercisePicture({ imageKey: 'icon-barbell' })).toBe(true);
    expect(hasExercisePicture({ imageKey: 'air-squat' })).toBe(true);
    expect(hasExercisePicture({ imageKey: 'icon-initials' })).toBe(false);
    expect(hasExercisePicture({ imageKey: null })).toBe(false);
    expect(hasExercisePicture(undefined)).toBe(false);
  });
});
