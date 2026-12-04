import { describe, expect, it } from 'vitest';
import { isTimedRoutine, savedRoutineType, stepSettingsOf } from './timedRoutine';

describe('stepSettingsOf', () => {
  it('copies every step setting, null when absent', () => {
    expect(stepSettingsOf({ exerciseId: 4, stepMode: 'timed', targetDurationSeconds: 300, targetNote: 'level 8' })).toEqual({
      stepMode: 'timed',
      targetDurationSeconds: 300,
      restAfterSeconds: null,
      targetNote: 'level 8',
    });
  });

  it('reads a step cached before the fields existed as all null', () => {
    expect(stepSettingsOf({ exerciseId: 4 })).toEqual({
      stepMode: null,
      targetDurationSeconds: null,
      restAfterSeconds: null,
      targetNote: null,
    });
  });
});

describe('savedRoutineType', () => {
  it('sends nothing for a routine read before routine types existed, so the server keeps its settings', () => {
    expect(savedRoutineType({ id: 1, name: 'Old cache', exercises: [] })).toBeUndefined();
  });

  it('sends the type the routine was read with', () => {
    expect(savedRoutineType({ id: 1, routineType: 'timed' })).toBe('timed');
    expect(savedRoutineType({ id: 1, routineType: 'standard' })).toBe('standard');
  });

  it('a new routine is standard unless the editor chose otherwise', () => {
    expect(savedRoutineType(null)).toBe('standard');
    expect(savedRoutineType(null, 'timed')).toBe('timed');
  });

  it('an explicit choice wins, even over an unknown cached type', () => {
    expect(savedRoutineType({ id: 1 }, 'timed')).toBe('timed');
  });
});

describe('isTimedRoutine', () => {
  it('only a routine marked timed is timed; missing or unknown reads as standard', () => {
    expect(isTimedRoutine({ routineType: 'timed' })).toBe(true);
    expect(isTimedRoutine({ routineType: 'standard' })).toBe(false);
    expect(isTimedRoutine({})).toBe(false);
    expect(isTimedRoutine({ routineType: 'interval' })).toBe(false);
  });
});
