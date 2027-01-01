import { describe, expect, it } from 'vitest';
import { ENTRY, planOf } from './programPlan';
import { movedTo, planAfter, programResult, sinceTheStart, weekPiles } from './programResult';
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
const result = (entries, history) => programResult(planAfter(program(entries), run(), new Date(at(14, 1))), routinesDone(history));

describe('where a workout brings its program', () => {
  it('counts it, recorded yet or not', () => {
    const entries = [done(0, 1), done(7, 2)];
    expect(planAfter(program([done(0, 1)]), run({ program: { programId: 1, lap: 2, week: 1, workoutId: 11 } }))).toMatchObject({ done: 2, total: 3, finished: false });
    expect(planAfter(program(entries), run())).toMatchObject({ done: 3, left: 0, finished: true });
    expect(planAfter(program([...entries, done(14, 3, { key: 'last' })]), run())).toMatchObject({ done: 3, finished: true });
  });

  it('is nothing from outside a program', () => {
    expect(planAfter(program([done(0, 1), done(7, 2)]), run({ program: undefined }))).toBeNull();
    expect(planAfter(undefined, run())).toBeNull();
  });
});

describe('the weeks, piled up', () => {
  const weeks = (n, states = {}) => ({ weeks: Array.from({ length: n }, (_, i) => ({ number: i + 1, done: states[i + 1] ?? 1, slots: [{ state: 'done', i }] })) });
  const steps = (slot) => [{ name: 'Squat', imageKey: `squat-${slot.i}` }, { name: 'Mine' }, { name: 'Squat', imageKey: `squat-${slot.i}` }];
  const said = (plan) => weekPiles(plan, steps).map((p) => [p.from, p.to]);

  it('is a box a week, and a few weeks to a box in a long program', () => {
    expect(said(weeks(1))).toEqual([[1, 1]]);
    expect(said(weeks(4))).toEqual([[1, 1], [2, 2], [3, 3], [4, 4]]);
    expect(said(weeks(12))).toEqual([[1, 3], [4, 6], [7, 9], [10, 12]]);
    expect(said(weeks(6)).flat().filter((_, i) => i % 2)).toHaveLength(4);
    expect(said(weeks(6)).at(-1)[1]).toBe(6);
  });

  it('leaves out a week nobody did, and draws each exercise once', () => {
    expect(said(weeks(3, { 2: 0 }))).toEqual([[1, 1], [3, 3]]);
    expect(weekPiles(weeks(1), steps)[0].pictures).toEqual([expect.stringContaining('squat-0.webp')]);
  });
});

describe('what it came to', () => {
  const entries = [done(0, 1), done(7, 2)];

  it('is the workouts, the program’s weeks done, their time, and what got heavier, the biggest step first', () => {
    const history = [
      workout(14, { Squat: [set(35), set(30)], Row: [set(30)], Press: [set(20)] }),
      workout(7, { Squat: [set(50)], Row: [set(25)], Press: [set(25)] }),
      workout(0, { Squat: [set(25)], Row: [set(20)], Press: [set(20)] }),
    ];
    expect(result(entries, history)).toEqual({
      workouts: 3,
      weeks: 3,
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
    expect(programResult(planAfter(program(entries), run()), null)).toMatchObject({ workouts: 3, seconds: null, lifts: [] });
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

// Nate, 2026-12-29, version A: on a program's page, its best set the first time against the best since.
describe('what went up since the start', () => {
  const since = (entries, history, unit = 'lb') => sinceTheStart(planOf(program(entries)), routinesDone(history), unit);
  const entries = [done(0, 1), done(7, 2), done(14, 3)];
  const three = (first, second, third) => [workout(14, { Squat: third }), workout(7, { Squat: second }), workout(0, { Squat: first })];
  const text = (...times) => since(entries, three(...times)).rows[0]?.text;

  it('keeps the best, so an easy week at the end takes nothing away', () => {
    expect(since(entries, three([set(25), set(20)], [set(40)], [set(20)]))).toEqual({
      week: 1, up: 1,
      rows: [{ exerciseId: 1, name: 'Squat', up: true, text: '25 → 40 lb', series: [25, 40, 20] }],
    });
  });

  it('counts more reps at the same weight, and says it of an exercise without one', () => {
    expect(text([set(25)], [set(25, { reps: 12 })], [set(20)])).toBe('25 lb, 8 → 12 reps');
    expect(text([set(0, { reps: 10 })], [set(0, { reps: 14 })], [set(0, { reps: 9 })])).toBe('10 → 14 reps');
    expect(text([set(0, { reps: 0, durationSeconds: 30 })], [set(0, { reps: 0, durationSeconds: 75 })], [])).toBe('0:30 → 1:15');
  });

  it('says the same, never that something went down', () => {
    expect(since(entries, three([set(25)], [set(20)], [set(15)]))).toMatchObject({ up: 0, rows: [{ up: false, text: '25 lb, the same' }] });
  });

  it('reads both in the person’s own unit', () => {
    expect(since(entries, three([set(20, { unit: 'kg' })], [set(25, { unit: 'kg' })], []), 'kg').rows[0].text).toBe('20 → 25 kg');
  });

  it('leaves out what was done once, warm-ups, and where more isn’t better', () => {
    const history = [
      workout(7, { Squat: [set(30)], Dip: [set(20, { assisted: true })], Row: [set(90, { warmup: true })], Run: [set(0, { reps: 0, durationSeconds: 900, distance: 2, distanceUnit: 'mi' })] }),
      workout(0, { Squat: [set(25)], Dip: [set(40, { assisted: true })], Row: [set(45, { warmup: true })], Run: [set(0, { reps: 0, durationSeconds: 600, distance: 1, distanceUnit: 'mi' })], Press: [set(10)] }),
    ];
    expect(since(entries, history).rows.map((r) => r.name)).toEqual(['Squat']);
  });

  it('counts only the program’s own workouts, from the week they began at', () => {
    const history = [workout(14, { Squat: [set(35)] }), workout(7, { Squat: [set(30)] }), workout(3, { Squat: [set(90)] })];
    expect(since([done(7, 2), done(14, 3)], history)).toMatchObject({ week: 2, rows: [{ text: '30 → 35 lb' }] });
  });

  it('puts what went up first, the biggest step at the top', () => {
    const history = [
      workout(7, { Same: [set(50)], Squat: [set(30)], Row: [set(40)] }),
      workout(0, { Same: [set(50)], Squat: [set(25)], Row: [set(20)] }),
    ];
    expect(since(entries, history)).toMatchObject({ up: 2, rows: [{ name: 'Row' }, { name: 'Squat' }, { name: 'Same' }] });
  });

  it('has nothing to say without History', () => {
    expect(sinceTheStart(planOf(program(entries)), null, 'lb')).toEqual({ week: null, up: 0, rows: [] });
  });
});

// Its set stays with it, and the page says the day it is on now (2.6 test, PRG-F8 and JRN-F5).
describe('a workout moved to another day in History', () => {
  const inWeek = (session, week, id = 5) => ({ ...session, runs: session.runs.map((r) => ({ ...r, program: { id, name: 'Plan', week } })) });
  const plan = planOf({ ...program([done(7, 1), done(9, 2)]), id: 5 });
  const moved = (history) => [...movedTo(plan, routinesDone(history))];
  const second = inWeek(workout(9, { Squat: [set(30)] }), 2);

  it('is found by its program and week, earlier or later', () => {
    const first = inWeek(workout(4, { Squat: [set(20)] }), 1);
    expect(moved([second, first])).toEqual([['k7', at(4)]]);
    expect(sinceTheStart(plan, routinesDone([second, first]), 'lb')).toMatchObject({ week: 1, up: 1, rows: [{ text: '20 → 30 lb' }] });
    expect(moved([inWeek(workout(12, { Squat: [set(20)] }), 1), second])).toEqual([['k7', at(12)]]);
  });

  it('never takes the place of the one done that day, nor comes from another program', () => {
    const ontoTheSecond = inWeek(workout(9, { Squat: [set(20)] }), 1);
    expect(sinceTheStart(plan, routinesDone([ontoTheSecond, second]), 'lb').rows[0].text).toBe('20 → 30 lb');
    expect(moved([second, inWeek(workout(4, { Squat: [set(20)] }), 1, 6)])).toEqual([]);
    // The same day's, in another program with a routine of the same name.
    const others = inWeek(workout(7, { Squat: [set(95)] }), 1, 6);
    expect(sinceTheStart(plan, routinesDone([second, others]), 'lb').rows).toEqual([]);
  });
});
