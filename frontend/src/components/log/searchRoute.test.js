import { describe, expect, it } from 'vitest';
import { LOG_PATH, exerciseIdFromPath, exercisePath, isLogScreenPath, keepsPastWorkoutOpen, logPathNow } from './searchRoute';

// The open exercise is a route; these are the two directions of its path.
describe('the exercise route', () => {
  it('round-trips a server id as a number, so it equals the ids in the exercise lists', () => {
    expect(exercisePath(42)).toBe('/app/log/exercise/42');
    expect(exerciseIdFromPath(exercisePath(42))).toBe(42);
  });

  it('round-trips a not-yet-synced temp id as itself', () => {
    const temp = 'temp-exercise-1764400000000-ab12';
    expect(exerciseIdFromPath(exercisePath(temp))).toBe(temp);
  });

  it('names no exercise on any other path', () => {
    expect(exerciseIdFromPath('/app/log')).toBeNull();
    expect(exerciseIdFromPath('/app/log/search')).toBeNull();
    expect(exerciseIdFromPath('/app/log/exercise/')).toBeNull();
    expect(exerciseIdFromPath('/app/log/exercise/4/extra')).toBeNull();
    expect(exerciseIdFromPath('/app/history')).toBeNull();
  });

  it('names no exercise, and does not throw, on a malformed escape', () => {
    expect(() => exerciseIdFromPath('/app/log/exercise/%E0')).not.toThrow();
    expect(exerciseIdFromPath('/app/log/exercise/%E0')).toBeNull();
    expect(exerciseIdFromPath('/app/log/exercise/%')).toBeNull();
    expect(isLogScreenPath('/app/log/exercise/%E0')).toBe(false);
  });

  it('counts the Log page and an exercise as Log screens to come back to, never the search', () => {
    expect(isLogScreenPath('/app/log')).toBe(true);
    expect(isLogScreenPath('/app/log/exercise/42')).toBe(true);
    expect(isLogScreenPath('/app/log/search')).toBe(false);
    expect(isLogScreenPath('/app/history')).toBe(false);
  });

  // Nate, 2027-01-01: Log opened on an exercise from weeks ago, with what was next behind it.
  it('comes back to the exercise left open, for a day', () => {
    const at = Date.parse('2027-01-01T18:00:00Z');
    const hours = (n) => at + n * 3_600_000;
    expect(logPathNow('/app/log/exercise/5', at, hours(23))).toBe('/app/log/exercise/5');
    expect(logPathNow('/app/log/exercise/5', at, hours(25))).toBe(LOG_PATH);
    expect(logPathNow('/app/log/exercise/5', null, at)).toBe('/app/log/exercise/5'); // kept by an older build
  });

  it('keeps a past workout being edited open on the way to an exercise’s own page, its workouts and back, and nowhere else', () => {
    const page = '/app/trends/exercise/42';
    expect(keepsPastWorkoutOpen({ pathname: '/app/log/search', state: null })).toBe(true);
    expect(keepsPastWorkoutOpen({ pathname: page, state: { from: 'log' } })).toBe(true);
    expect(keepsPastWorkoutOpen({ pathname: page, state: { from: 'prs' } })).toBe(false);
    expect(keepsPastWorkoutOpen({ pathname: '/app/history', state: { from: 'log' } })).toBe(true);
    expect(keepsPastWorkoutOpen({ pathname: '/app/history', state: null })).toBe(false);
    expect(keepsPastWorkoutOpen({ pathname: '/app/routines/r', state: { from: 'log' } })).toBe(false);
  });
});
