import { describe, expect, it } from 'vitest';
import { NOW, ZONE, dayAgo, digestsOf, hold, lift, routineRun, sessionsOf } from '../test/trendsHistory';
import { averageSeconds, onlyStartedToday, routineExercises, routinesDone, onlyStartedAnyToday, routinesInPeriod, setCount, stoppedEarly, withProgramCopies } from './routineTrends';
import { stepAsDone } from './stepAlternatives';
import { COOLDOWN, ROUTINE_TIMED } from './timedSteps';
import { trendsPeriod } from './trendsPeriod';

const RANGE = { weeks: 12, zone: ZONE, now: NOW };
const PUSH = { id: 3, name: 'Push Day', exercises: [{ id: 31, exerciseId: 1, exerciseName: 'Bench Press' }, { id: 32, exerciseId: 3, exerciseName: 'Pull-up' }] };
const push = (over) => routineRun(3, 'Push Day', over);
const inPeriod = (log, runs, { routines = [PUSH], over } = {}) => {
  const range = { ...RANGE, ...over };
  return routinesInPeriod(routinesDone(sessionsOf(log, runs), { routines }), trendsPeriod(digestsOf(log), range), range);
};

describe('routinesDone', () => {
  it('has every time a routine was done, newest first, with all of a workout when History names no parts', () => {
    const done = routinesDone(sessionsOf({ 1: { 1: [lift(145, 5)], 3: [lift(0, 9)] }, 8: { 1: [lift(135, 5)] } }, { 1: [push()], 8: [push({ seconds: 1800 })] }));
    expect(done.get(3).times.map((t) => [t.entries.length, setCount(t), t.seconds])).toEqual([[2, 2, 2400], [1, 1, 1800]]);
  });

  it('takes only the sets done in it, so a lift done on its own afterwards is not the routine’s', () => {
    const done = routinesDone(sessionsOf({ 1: { 1: [lift(135, 5), lift(225, 1)] } }, { 1: [push({ parts: [{ exerciseId: 1, sets: [0] }] })] }));
    expect(done.get(3).times[0].entries[0].sets.map((s) => s.weight)).toEqual([135]);
  });

  it('counts twice in a workout as two times, each with its own sets', () => {
    const half = (sets) => push({ parts: [{ exerciseId: 1, sets }] });
    const { times } = routinesDone(sessionsOf({ 1: { 1: [lift(135, 5), lift(140, 5)] } }, { 1: [half([0]), half([1])] })).get(3);
    expect(times.map((t) => t.entries[0].sets[0].weight)).toEqual([140, 135]);
    expect(new Set(times.map((t) => t.id)).size).toBe(2);
  });

  it('counts a second start that only did what was left as the same time', () => {
    const part = (exerciseId, over) => push({ parts: [{ exerciseId, sets: [0] }], ...over });
    const log = { 1: { 1: [lift(135, 5)], 3: [lift(0, 9)] } };
    const { times } = routinesDone(sessionsOf(log, { 1: [part(1, { seconds: 600 }), part(3, { seconds: null })] })).get(3);
    expect(times.map((t) => [t.entries.map((e) => e.exerciseId), t.seconds])).toEqual([[[1, 3], 600]]);
  });

  it('keeps two routines with one name apart, and gives one the name it has now', () => {
    const history = sessionsOf({ 1: { 1: [lift(145, 5)] }, 8: { 1: [lift(135, 5)] } }, { 1: [push()], 8: [routineRun(4, 'Push Day')] });
    const done = routinesDone(history, { routines: [{ ...PUSH, name: 'Push Hard' }] });
    expect([...done.values()].map((r) => [r.routineId, r.name, r.times.length]).sort()).toEqual([[3, 'Push Hard', 1], [4, 'Push Day', 1]]);
  });

  it('keeps a deleted routine under the last name it had', () => {
    const done = routinesDone(sessionsOf({ 1: { 1: [lift(145, 5)] }, 8: { 1: [lift(135, 5)] } }, { 1: [push()], 8: [routineRun(3, 'Old name')] }));
    expect(done.get(3)).toMatchObject({ name: 'Push Day', routine: null });
  });

  it('reads the months of the synced store as it does a plain list', () => {
    const [newer, older] = sessionsOf({ 1: { 1: [lift(145, 5)] }, 40: { 1: [lift(135, 5)] } }, { 1: [push()], 40: [push()] });
    const months = { months: { '2026-11': { sessions: [older] }, '2026-12': { sessions: [newer] } } };
    expect(routinesDone(months).get(3).times.map((t) => t.startedAt)).toEqual([newer.startedAt, older.startedAt]);
  });

  it('has nothing for workouts from an older copy of History, which say no routines', () => {
    const history = sessionsOf({ 1: { 1: [lift(145, 5)] } }).map(({ runs: _, ...session }) => session);
    expect(routinesDone(history).size).toBe(0);
  });

  describe('with sets still waiting to sync', () => {
    const waiting = (set, over) => ({ ...set, optimistic: true, loggedAt: new Date(NOW).toISOString(), routineRun: { key: 'k', routineId: 3, routineName: 'Push Day', startedAt: new Date(NOW - 6e5).toISOString(), stepId: 31, ...over } });
    const live = (id, entries) => ({ id, startedAt: new Date(NOW - 6e5).toISOString(), entries });

    it('counts a routine done entirely offline', () => {
      const done = routinesDone([], { live: live('live', [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [waiting(lift(145, 5))] }]), routines: [PUSH] });
      expect(done.get(3).times).toHaveLength(1);
      expect(done.get(3).times[0].seconds).toBe(600);
    });

    it('joins them to the time already synced, rather than counting it again', () => {
      const [session] = sessionsOf({ 0: { 1: [lift(135, 5)] } }, { 0: [push({ seconds: 60 })] });
      const bench = { ...session.entries[0], sets: [...session.entries[0].sets, waiting(lift(140, 5))] };
      const { times } = routinesDone([session], { live: live(session.id, [bench]), routines: [PUSH] }).get(3);
      expect(times).toHaveLength(1);
      expect(setCount(times[0])).toBe(2);
      expect(times[0].seconds).toBe(600);
    });

    it('leaves out a set of an exercise that isn’t in the routine, as the server will', () => {
      const other = { exerciseId: 2, exerciseName: 'Calf Raise', sets: [waiting(lift(90, 10), { stepId: null })] };
      expect(routinesDone([], { live: live('live', [other]), routines: [PUSH] }).size).toBe(0);
    });
  });
});

describe('routinesInPeriod', () => {
  it('lists what was done in the period, the most done first, then the latest', () => {
    const log = Object.fromEntries([1, 3, 5, 10, 120].map((day) => [day, { 1: [lift(135, 5)] }]));
    const runs = { 1: [routineRun(5, 'Legs')], 3: [routineRun(4, 'Pull')], 5: [push()], 10: [push()], 120: [routineRun(6, 'Long ago')] };
    expect(inPeriod(log, runs).map((r) => [r.name, r.inPeriod.length, r.lastDay])).toEqual([
      ['Push Day', 2, dayAgo(5)],
      ['Legs', 1, dayAgo(1)],
      ['Pull', 1, dayAgo(3)],
    ]);
  });

  it('marks each week on one scale for every routine, this week last', () => {
    const log = Object.fromEntries([1, 3, 10].map((day) => [day, { 1: [lift(135, 5)] }]));
    const [three, legs] = inPeriod(log, { 1: [push()], 3: [push()], 10: [routineRun(5, 'Legs')] });
    expect(three.marks).toHaveLength(legs.marks.length);
    expect(three.marks.slice(-2)).toEqual([0, 2]);
    expect(legs.marks.slice(-2)).toEqual([1, 0]);
  });

  it('marks no more than the last 12 months over a long time', () => {
    const log = Object.fromEntries([1, 200, 700].map((day) => [day, { 1: [lift(135, 5)] }]));
    const [three] = inPeriod(log, { 1: [push()], 200: [push()], 700: [push()] }, { over: { weeks: 260 } });
    expect(three.inPeriod).toHaveLength(3);
    expect(three.marks).toHaveLength(12);
    expect(three.marks.reduce((a, b) => a + b)).toBe(2);
  });
});

describe('routineExercises', () => {
  const exercises = (log, runs, routine = PUSH) => routineExercises(routinesDone(sessionsOf(log, runs), { routines: routine ? [routine] : [] }).get(3), RANGE);

  it('is in the routine’s order, with an exercise since taken out after it', () => {
    const log = { 1: { 3: [lift(0, 9)], 1: [lift(145, 5)] }, 8: { 2: [lift(100, 10)], 1: [lift(135, 5)] } };
    expect(exercises(log, { 1: [push()], 8: [push()] }).map((e) => [e.name, e.current])).toEqual([['Bench Press', true], ['Pull-up', true], ['Calf Raise', false]]);
  });

  it('keeps one done instead of another the last time, and any alternative the routine offers', () => {
    const swapped = { 1: { 2: [lift(100, 10)] }, 8: { 1: [lift(135, 5)], 4: [hold(30)] } };
    const withAlternative = { ...PUSH, exercises: [{ ...PUSH.exercises[0], alternatives: [{ exerciseId: 4 }] }] };
    const rows = exercises(swapped, { 1: [push()], 8: [push()] }, withAlternative);
    expect(rows.every((e) => e.current)).toBe(true);
    expect(rows).toHaveLength(3);
  });

  it('keeps the routine’s own exercise when this person now does another there', () => {
    const own = PUSH.exercises[0];
    const doing = { ...PUSH, exercises: [stepAsDone({ ...own, chosen: { exerciseId: 4, exerciseName: 'Plank' } })] };
    const log = { 1: { 4: [hold(30)] }, 8: { 1: [lift(135, 5)] } };
    expect(exercises(log, { 1: [push()], 8: [push()] }, doing).every((e) => e.current)).toBe(true);
  });

  it('knows a hold the clock ended from one held as long as possible', () => {
    const planks = (sets) => exercises({ 1: { 4: sets } }, { 1: [push()] })[0].clocked;
    expect(planks([{ ...hold(40), clockTimed: true }])).toBe(true);
    expect(planks([hold(95)])).toBe(false);
  });
});

// "Started today" (Nate, 2026-12-30): what History has of a time says whether it got to the routine's end.
describe('stopped early', () => {
  const step = (exerciseId, over) => ({ exerciseId, ...over });
  const routine = (steps, over) => ({ exercises: steps, ...over });
  const time = (sets, startedAt = new Date(NOW).toISOString()) => ({
    startedAt,
    entries: Object.entries(sets).map(([id, n]) => ({ exerciseId: Number(id), sets: Array.from({ length: n }, () => lift(100, 5)) })),
  });
  const four = [step(1), step(2), step(3), step(4)];

  it('is one that never reached the last exercise', () => {
    expect(stoppedEarly(routine(four), time({ 1: 3 }))).toBe(true);
    expect(stoppedEarly(routine(four), time({ 1: 3, 2: 3, 3: 3 }))).toBe(true);
    expect(stoppedEarly(routine(four), time({ 1: 3, 2: 3, 3: 3, 4: 1 }))).toBe(false);
  });

  it('is not one with an exercise skipped or swapped on the way, or without the cool-down', () => {
    expect(stoppedEarly(routine(four), time({ 1: 3, 3: 3, 4: 3 }))).toBe(false);
    expect(stoppedEarly(routine(four), time({ 1: 3, 2: 3, 3: 3, 99: 3 }))).toBe(false);
    expect(stoppedEarly(routine([step(1), step(2, { alternatives: [{ exerciseId: 9 }] })]), time({ 1: 1, 9: 1 }))).toBe(false);
    expect(stoppedEarly(routine([step(1), step(2), step(3, { section: COOLDOWN })]), time({ 1: 1, 2: 1 }))).toBe(false);
  });

  it('is the last one alone, done out of order', () => {
    expect(stoppedEarly(routine(four), time({ 4: 3 }))).toBe(true);
  });

  it('counts the rounds where the clock plays them', () => {
    const timed = routine([step(1), step(2)], { routineType: ROUTINE_TIMED, rounds: 2 });
    expect(stoppedEarly(timed, time({ 1: 1, 2: 1 }))).toBe(true);
    expect(stoppedEarly(timed, time({ 1: 2, 2: 2 }))).toBe(false);
    expect(stoppedEarly(routine([step(1), step(2), step(1)]), time({ 1: 1, 2: 1 }))).toBe(true);
  });

  it('counts two exercises that offer the same alternative as two', () => {
    const alt = { alternatives: [{ exerciseId: 9 }] };
    expect(stoppedEarly(routine([step(1, alt), step(2, alt)]), time({ 1: 3, 2: 1 }))).toBe(false);
  });

  it('is over for the day once one of today’s got there', () => {
    const now = new Date(NOW);
    const yesterday = new Date(NOW - 864e5).toISOString();
    expect(onlyStartedToday(routine(four), [time({ 1: 1 })], now)).toBe(true);
    expect(onlyStartedToday(routine(four), [time({ 1: 1 }), time({ 1: 1, 2: 1, 3: 1, 4: 1 })], now)).toBe(false);
    expect(onlyStartedToday(routine(four), [time({ 1: 1 }, yesterday)], now)).toBe(false);
  });
});

it('averages the length over the times that were measured, or has none', () => {
  expect(averageSeconds([{ seconds: 600 }, { seconds: null }, { seconds: 1200 }])).toBe(900);
  expect(averageSeconds([{ seconds: null }])).toBeNull();
});

// Nate, 2027-01-01: "You do it as a routine twice ... You do that routine through the program ... you've done it 3 times".
describe('a routine and the copies programs made of it', () => {
  const COPY = { id: 50, name: 'Push Day', programId: 9, listedRoutineId: 3, exercises: [...PUSH.exercises, { id: 53, exerciseId: 5, exerciseName: 'Dip' }] };
  const log = { 1: { 1: [lift(145, 5)], 5: [lift(0, 8)] }, 4: { 1: [lift(140, 5)] }, 8: { 1: [lift(135, 5)] } };
  const runs = { 1: [routineRun(50, 'Push Day')], 4: [push()], 8: [push()] };
  const counted = (routines) => withProgramCopies(routinesDone(sessionsOf(log, runs), { routines }), routines);

  it('are one, each workout counted once, though the program’s version has another exercise', () => {
    const done = counted([PUSH, COPY]);
    expect([...done.keys()]).toEqual([3]);
    expect(done.get(3)).toMatchObject({ routineId: 3, routine: PUSH, name: 'Push Day' });
    expect(done.get(3).times.map((t) => t.startedAt)).toEqual([1, 4, 8].map((d) => sessionsOf(log, runs).find((s) => s.startedAt === dayAgo(d) || s.entries[0].sets[0].weight === { 1: 145, 4: 140, 8: 135 }[d]).startedAt));
    const bench = routineExercises(done.get(3), RANGE).find((e) => e.exerciseId === 1);
    expect(bench.points).toHaveLength(3);
  });

  it('are still apart where a program matches by its own copy', () => {
    expect([...routinesDone(sessionsOf(log, runs), { routines: [PUSH, COPY] }).keys()].sort()).toEqual([3, 50]);
  });

  it('stay the copy’s own when the routine isn’t on this person’s list', () => {
    expect([...counted([COPY]).keys()].sort()).toEqual([3, 50]);
  });

  it('say "Started today" by the version done, not the one on the list', () => {
    const today = (exerciseIds) => sessionsOf({ 0: Object.fromEntries(exerciseIds.map((id) => [id, [lift(50, 8)]])) }, { 0: [routineRun(50, 'Push Day')] }).map((s) => ({ ...s, startedAt: new Date().toISOString() }));
    expect(onlyStartedAnyToday(PUSH, [PUSH, COPY], today([1, 3]), null)).toBe(true);
    expect(onlyStartedAnyToday(PUSH, [PUSH, COPY], today([1, 3, 5]), null)).toBe(false);
    expect(onlyStartedAnyToday(PUSH, [PUSH, COPY], [], null)).toBe(false);
  });
});
