import { describe, expect, it } from 'vitest';
import { ENTRY } from './programPlan';
import { finishedBy, programResult } from './programResult';
import { routinesDone } from './routineTrends';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 5, 12);
const at = (days, hours = 0) => new Date(START + days * 24 * HOUR + hours * HOUR).toISOString();

const set = (weight, over = {}) => ({ weight, reps: 8, unit: 'lb', ...over });
let nextId = 0;
// A workout holding one time of a routine, `sets` by exercise name.
const workout = (days, sets, { routineId = 1, routineName = 'Legs', seconds = 1800 } = {}) => ({
  id: (nextId += 1),
  startedAt: at(days),
  runs: [{ routineId, routineName, seconds }],
  entries: Object.entries(sets).map(([exerciseName, list], i) => ({ exerciseId: i + 1, exerciseName, sets: list })),
});
const done = (days, lap, extra = {}) => ({ key: `k${days}`, kind: ENTRY.DONE, lap, workoutId: 11, routineName: 'Legs', happenedAt: at(days, 1), ...extra });
const program = (entries) => ({ timesAround: 3, workouts: [{ id: 11, week: 1, routineId: 1, name: 'Legs' }], mine: { entries } });
const run = (over = {}) => ({ key: 'last', routineName: 'Legs', program: { programId: 1, lap: 3, week: 1, workoutId: 11 }, ...over });
const result = (entries, history) => programResult(finishedBy(program(entries), run(), new Date(at(14, 1))), routinesDone(history), Date.parse(at(14, 1)));

describe('whether a workout finishes the program', () => {
  it('does when nothing is left after it, recorded yet or not', () => {
    const entries = [done(0, 1), done(7, 2)];
    expect(finishedBy(program(entries), run())).toMatchObject({ done: 3, left: 0 });
    expect(finishedBy(program([...entries, done(14, 3, { key: 'last' })]), run())).toMatchObject({ done: 3 });
  });

  it('does not with some left, or from outside a program', () => {
    expect(finishedBy(program([done(0, 1)]), run())).toBeNull();
    expect(finishedBy(program([done(0, 1), done(7, 2)]), run({ program: undefined }))).toBeNull();
    expect(finishedBy(undefined, run())).toBeNull();
  });
});

describe('what it came to', () => {
  const entries = [done(0, 1), done(7, 2)];

  it('is the workouts, the weeks they took, their time, and what got heavier, the biggest step first', () => {
    const history = [
      workout(14, { Squat: [set(35), set(30)], Row: [set(30)], Press: [set(20)] }),
      workout(7, { Squat: [set(50)], Row: [set(25)], Press: [set(25)] }),
      workout(0, { Squat: [set(25)], Row: [set(20)], Press: [set(20)] }),
    ];
    expect(result(entries, history)).toEqual({
      workouts: 3,
      weeks: 2,
      seconds: 5400,
      lifts: [
        { exerciseId: 2, name: 'Row', from: 20, to: 30, unit: 'lb' },
        { exerciseId: 1, name: 'Squat', from: 25, to: 35, unit: 'lb' },
      ],
    });
  });

  it('leaves the time out when a workout wasn’t done in Huddle, and says nothing without History', () => {
    const history = [workout(14, { Squat: [set(35)] }), workout(0, { Squat: [set(25)] })];
    expect(result(entries, history)).toMatchObject({ workouts: 3, seconds: null, lifts: [{ from: 25, to: 35 }] });
    expect(programResult(finishedBy(program(entries), run()), null)).toMatchObject({ workouts: 3, seconds: null, lifts: [] });
  });

  it('counts only the program’s own workouts, never a warm-up or the help of a machine', () => {
    const history = [
      workout(14, { Squat: [set(30), set(90, { warmup: true })], Dip: [set(40, { assisted: true })] }),
      workout(3, { Squat: [set(10)] }), // the same routine, on its own
      workout(0, { Squat: [set(25)], Dip: [set(20, { assisted: true })] }),
    ];
    expect(result(entries, history).lifts).toEqual([{ exerciseId: 1, name: 'Squat', from: 25, to: 30, unit: 'lb' }]);
  });

  it('reads the first weight in the unit of the last', () => {
    const history = [workout(14, { Squat: [set(20, { unit: 'kg' })] }), workout(0, { Squat: [set(33)] })];
    expect(result(entries, history).lifts[0]).toMatchObject({ from: 15, to: 20, unit: 'kg' });
  });
});
