import { describe, expect, it } from 'vitest';
import { beatText, numbersToBeat } from './numbersToBeat';

let id = 1;
const set = (weight, reps, more = {}) => ({ weight, reps, unit: 'lb', durationSeconds: null, ...more });
const workout = (lifts, workoutId = id++) => ({
  id: workoutId,
  startedAt: '2026-12-01T12:00:00Z',
  entries: Object.entries(lifts).map(([name, sets], i) => ({ exerciseId: name, exerciseName: name, sets, order: i })),
});
const ask = (today, earlier = [], more = {}) => numbersToBeat([workout(today, 99), ...earlier.map((w) => workout(w))], { workoutId: 99, weightIncrement: 5, ...more });
const numbers = (answer) => answer?.lifts.map((l) => [l.name, l.set.weight, l.set.reps]) ?? null;

// Nate, 2026-12-30: "Beat these next time", three at most, with the exact number.
describe('numbersToBeat', () => {
  it('is one more rep than the best set of a first workout', () => {
    const answer = ask({ Bench: [set(185, 5), set(185, 6)], Incline: [set(60, 10)] });
    expect(numbers(answer)).toEqual([['Bench', 185, 7], ['Incline', 60, 11]]);
    expect(answer.lifts[0].today).toMatchObject({ weight: 185, reps: 6 });
    expect(beatText(answer)).toBe('One more rep on either is a PR.');
  });

  it('is held to the best ever, not to today', () => {
    // 185 x 6 stands at 222 lb; 180 x 6 needs 8 reps to pass it (180 x 7 is 222).
    expect(numbers(ask({ Bench: [set(180, 6)] }, [{ Bench: [set(185, 6)] }]))).toEqual([['Bench', 180, 8]]);
  });

  it('leaves out a lift whose record is not one good day away', () => {
    expect(ask({ Bench: [set(135, 5)] }, [{ Bench: [set(225, 5)] }])).toBeNull();
  });

  it('asks for more weight once more reps stop counting', () => {
    const answer = ask({ Curl: [set(30, 12)] });
    expect(numbers(answer)).toEqual([['Curl', 35, 12]]);
    expect(beatText(answer)).toBe('That would be a PR.');
  });

  it('counts reps for a bodyweight exercise, past twelve too', () => {
    expect(numbers(ask({ 'Push-up': [set(0, 20)] }))).toEqual([['Push-up', 0, 21]]);
  });

  it('leaves out an exercise a coming week of the program has a weight for', () => {
    const today = { Row: [set(95, 8)], Press: [set(60, 8)] };
    expect(numbers(ask(today, [], { planned: new Set(['Row']) })).map(([name]) => name)).toEqual(['Press']);
  });

  it('names three at most, the nearest first', () => {
    const answer = ask({ Far: [set(180, 6)], A: [set(50, 8)], B: [set(60, 8)], C: [set(70, 8)] }, [{ Far: [set(185, 6)] }]);
    expect(numbers(answer).map(([name]) => name)).toEqual(['A', 'B', 'C']);
  });

  it('passes over what has no such number: a warm-up, a hold, a run, an assisted machine, a weight not recorded', () => {
    expect(
      ask({
        Squat: [set(45, 10, { warmup: true })],
        Plank: [set(0, 0, { durationSeconds: 45 })],
        Run: [set(0, 0, { durationSeconds: 900, distance: 2, distanceUnit: 'mi' })],
        Dip: [set(40, 8, { assisted: true })],
        Press: [set(0, 8, { weightNotRecorded: true })],
      }),
    ).toBeNull();
  });

  it('does not call it a PR while Free hides older workouts', () => {
    expect(beatText(ask({ Bench: [set(185, 6)] }, [], { hiddenSessions: 3 }))).toBe('A little more than today.');
  });
});
