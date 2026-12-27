import { describe, expect, it } from 'vitest';
import {
  convertDistance,
  defaultDistanceUnit,
  distanceStyleOf,
  formatDistance,
  formatPace,
  hasDistance,
  stepDistance,
} from './distance';
import { formatRestTime } from './datetime';
import { formatSet, formatSetSpaced } from './formatSet';
import { computePrefillDraft } from './formulas';

const run = { weight: 0, reps: 0, unit: 'lb', durationSeconds: 2190, distance: 4.1, distanceUnit: 'mi' };
const row = { ...run, durationSeconds: 484, distance: 2000, distanceUnit: 'm' };

describe('which exercises take a distance', () => {
  it('only a timed one with a style this build knows', () => {
    expect(distanceStyleOf({ trackingType: 'duration', distanceStyle: 'pace' })).toBe('pace');
    expect(distanceStyleOf({ trackingType: 'duration' })).toBeNull(); // a catalog from before the field
    expect(distanceStyleOf({ trackingType: 'duration', distanceStyle: 'laps' })).toBeNull();
    expect(distanceStyleOf({ trackingType: 'weight_reps', distanceStyle: 'pace' })).toBeNull();
    expect(distanceStyleOf(undefined)).toBeNull();
  });

  it('starts in the unit that goes with the weights, and a rower always in meters', () => {
    expect(defaultDistanceUnit('pace', 'lb')).toBe('mi');
    expect(defaultDistanceUnit('speed', 'kg')).toBe('km');
    expect(defaultDistanceUnit('split', 'lb')).toBe('m');
  });
});

describe('pace', () => {
  it('reads as time per mile, speed or split', () => {
    expect(formatPace(run, 'pace')).toBe('8:54 /mi');
    expect(formatPace({ ...run, distance: 12.4, durationSeconds: 2700 }, 'speed')).toBe('16.5 mph');
    expect(formatPace({ ...run, distance: 20, distanceUnit: 'km', durationSeconds: 2700 }, 'speed')).toBe('26.7 km/h');
    expect(formatPace(row, 'split')).toBe('2:01 /500 m');
  });

  it('can be read in the other unit', () => {
    expect(formatPace({ ...run, distance: 5, distanceUnit: 'km', durationSeconds: 1500 }, 'pace', 'mi')).toBe('8:03 /mi');
  });

  it('is nothing without both halves', () => {
    expect(formatPace({ ...run, distance: null }, 'pace')).toBeNull();
    expect(formatPace({ ...run, durationSeconds: null }, 'pace')).toBeNull();
    expect(formatPace(undefined, 'pace')).toBeNull();
  });
});

describe('the distance box', () => {
  it('steps by a tenth, or a hundred meters, and empties at the bottom', () => {
    expect(stepDistance(4.1, 'mi', 1)).toBe(4.2);
    expect(stepDistance(null, 'km', 1)).toBe(0.1);
    expect(stepDistance(2000, 'm', -1)).toBe(1900);
    expect(stepDistance(0.1, 'mi', -1)).toBeNull();
    expect(stepDistance(999.99, 'mi', 1)).toBe(999.99);
  });

  it('keeps the same run when the unit changes', () => {
    expect(convertDistance(4.1, 'mi', 'km')).toBe(6.6);
    expect(convertDistance(null, 'mi', 'km')).toBeNull();
    expect(convertDistance(5, 'km', 'km')).toBe(5);
  });
});

describe('a set with a distance, as text', () => {
  it('reads distance then time, with any weight carried first', () => {
    expect(formatSet(run)).toBe('4.1mi · 36:30');
    expect(formatSetSpaced(run)).toBe('4.1 mi · 36:30');
    expect(formatSet({ ...run, weight: 20 })).toBe('20lb · 4.1mi · 36:30');
    expect(formatSetSpaced(row)).toBe('2,000 m · 8:04');
    expect(formatDistance(26.2, 'mi')).toBe('26.2 mi');
  });

  it('leaves one without a distance as it always was', () => {
    expect(formatSet({ ...run, distance: null, distanceUnit: null })).toBe('36:30');
    expect(formatSet({ ...run, weight: 20, distance: null })).toBe('20lb×36:30');
    expect(hasDistance({ ...run, distance: 0 })).toBe(false);
    expect(hasDistance({ weight: 135, reps: 5, distance: 3, distanceUnit: 'mi' })).toBe(false);
  });

  it('says hours from an hour up', () => {
    expect(formatRestTime(3599)).toBe('59:59');
    expect(formatRestTime(3600)).toBe('1:00:00');
    expect(formatRestTime(6750)).toBe('1:52:30');
  });
});

describe('what cardio opens on', () => {
  const session = (...sets) => ({ sets });

  it('repeats the last set, distance and unit included', () => {
    const km = { ...run, distance: 5, distanceUnit: 'km' };
    expect(computePrefillDraft(session(km), [], 'lb', null, 'pace')).toMatchObject({
      durationSeconds: 2190, distance: 5, distanceUnit: 'km',
    });
  });

  it('has no time to suggest before there is one, and no made-up distance', () => {
    expect(computePrefillDraft(null, [], 'lb', null, 'pace')).toMatchObject({
      durationSeconds: null, distance: null, distanceUnit: 'mi',
    });
    const timed = { ...run, distance: null, distanceUnit: null };
    expect(computePrefillDraft(session(timed), [], 'kg', null, 'pace')).toMatchObject({
      durationSeconds: 2190, distance: null, distanceUnit: 'km',
    });
  });

  it('says nothing about distance for any other exercise', () => {
    expect(computePrefillDraft(session({ weight: 135, reps: 5, unit: 'lb' }), [], 'lb')).not.toHaveProperty('distance');
    expect(computePrefillDraft(null, [], 'lb').durationSeconds).toBe(30);
  });
});
