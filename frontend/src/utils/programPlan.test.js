import { describe, expect, it } from 'vitest';
import { DONE, ENTRY, SKIPPED, activeProgram, finishDay, nextDay, planOf, weeksAway, withQueuedEntries } from './programPlan';

// Two weeks, two workouts then one, done twice: six workouts.
const workouts = [
  { id: 11, week: 1, routineId: 1, name: 'Legs' },
  { id: 12, week: 1, routineId: 2, name: 'Push' },
  { id: 21, week: 2, routineId: 3, name: 'Pull' },
];
let clock = 0;
function entry(kind, lap, week, workoutId = null) {
  clock += 1;
  return { key: `k${clock}`, kind, lap, week, workoutId, happenedAt: new Date(Date.UTC(2026, 0, 1, 12, clock)).toISOString() };
}
// As the server sends one: it names its workout, not its week.
const done = (lap, week, id) => entry(ENTRY.DONE, lap, null, id);
const program = (entries = [], mine = {}) => ({ id: 1, timesAround: 2, workouts, mine: { startedAt: '2026-01-01T00:00:00Z', endedAt: null, trainingDays: null, entries, ...mine } });
const nextOf = (p) => {
  const { next } = planOf(p);
  return next && [next.weekNumber, next.workout.name];
};

describe('what is next', () => {
  it('starts at the first workout, also for somebody who has not started', () => {
    expect(nextOf(program())).toEqual([1, 'Legs']);
    expect(nextOf({ ...program(), mine: null })).toEqual([1, 'Legs']);
  });

  it('moves on in order, over what was skipped, and around again', () => {
    expect(nextOf(program([done(1, 1, 11)]))).toEqual([1, 'Push']);
    expect(nextOf(program([done(1, 1, 11), entry(ENTRY.SKIPPED, 1, 1, 12)]))).toEqual([2, 'Pull']);
    expect(nextOf(program([done(1, 1, 11), done(1, 1, 12), done(1, 2, 21)]))).toEqual([3, 'Legs']);
  });

  it('stays where it was when a later workout is done early', () => {
    const p = program([done(1, 1, 12)]);
    expect(nextOf(p)).toEqual([1, 'Legs']);
    expect(planOf(p).weeks[0].slots.map((s) => s.state)).toEqual([null, DONE]);
  });

  it('comes back to a workout that was undone', () => {
    expect(nextOf(program([entry(ENTRY.SKIPPED, 1, 1, 11), entry(ENTRY.UNDONE, 1, 1, 11)]))).toEqual([1, 'Legs']);
  });
});

describe('the count', () => {
  it('is what is done out of what is done and left, so a skipped one is in neither', () => {
    const plan = planOf(program([done(1, 1, 11), entry(ENTRY.SKIPPED, 1, 1, 12)]));
    expect([plan.done, plan.left, plan.total]).toEqual([1, 4, 5]);
    expect(plan.weeks[0].slots[1].state).toBe(SKIPPED);
  });

  it('keeps a workout done before the program dropped it', () => {
    const plan = planOf(program([done(1, 1, 99)]));
    expect([plan.done, plan.left]).toEqual([1, 6]);
  });

  it('finishes when nothing is left', () => {
    const all = [1, 2].flatMap((lap) => workouts.map((w) => done(lap, w.week, w.id)));
    const plan = planOf(program(all));
    expect(plan).toMatchObject({ finished: true, next: null, current: null, done: 6, left: 0 });
  });
});

describe('going to a week', () => {
  const threeDone = () => [done(1, 1, 11), done(1, 1, 12), done(1, 2, 21)];

  it('back: does it again from its first workout, and forgets only from there on', () => {
    const plan = planOf(program([...threeDone(), entry(ENTRY.GO_TO, 1, 2)]));
    expect([plan.next.weekNumber, plan.done, plan.left]).toEqual([2, 2, 4]);
  });

  it('ahead: leaves out what was jumped over, and keeps what was done', () => {
    const plan = planOf(program([done(1, 1, 11), entry(ENTRY.GO_TO, 2, 1)]));
    expect([plan.next.weekNumber, plan.done, plan.left]).toEqual([3, 1, 3]);
  });

  it('forgets nothing where the server moved the jump to the week’s new number', () => {
    const plan = planOf(program([...threeDone(), entry(ENTRY.CARRY_ON, 1, 2)]));
    expect([plan.next.weekNumber, plan.done]).toEqual([3, 3]);
  });

  it('finds the week of one still queued by its workout, once the weeks have moved', () => {
    expect(nextOf(program([entry(ENTRY.GO_TO, 1, 1, 21)]))).toEqual([2, 'Pull']);
  });

  // "0 of 0 done · Next: undefined", and no way on (Duet, 2026-12-31, F05).
  it('is in the last week when the one they were in is gone and nothing comes after it', () => {
    expect(nextOf(program([entry(ENTRY.GO_TO, 3, 1)]))).toEqual([4, 'Pull']);
    const all = [1, 2].flatMap((lap) => workouts.map((w) => done(lap, w.week, w.id)));
    expect(planOf(program([...all, entry(ENTRY.CARRY_ON, 3, 1)]))).toMatchObject({ finished: true, done: 6 });
  });

  it('is finished with every workout skipped', () => {
    const skipped = [1, 2].flatMap((lap) => workouts.map((w) => entry(ENTRY.SKIPPED, lap, null, w.id)));
    expect(planOf(program(skipped))).toMatchObject({ finished: true, next: null });
  });

  it('starting over is going to the first week', () => {
    const plan = planOf(program([...threeDone(), entry(ENTRY.GO_TO, 1, 1)]));
    expect([plan.next.weekNumber, plan.done, plan.left]).toEqual([1, 0, 6]);
  });
});

it('puts queued entries in by the time they happened, each key once', () => {
  const [a, b, c] = [done(1, 1, 11), done(1, 1, 12), entry(ENTRY.UNDONE, 1, 1, 12)];
  expect(withQueuedEntries([a, c], [b, c]).map((e) => e.key)).toEqual([a.key, b.key, c.key]);
});

it('is doing the program started last, and not one that was stopped', () => {
  const older = { id: 1, mine: { startedAt: '2026-01-01T00:00:00Z', endedAt: null } };
  const newer = { id: 2, mine: { startedAt: '2026-01-05T00:00:00Z', endedAt: null } };
  const stopped = { id: 3, mine: { startedAt: '2026-01-09T00:00:00Z', endedAt: '2026-01-10T00:00:00Z' } };
  expect(activeProgram([older, newer, stopped, { id: 4, mine: null }]).id).toBe(2);
  expect(activeProgram([stopped])).toBeNull();
});

describe('training days', () => {
  const MWF = 1 + 4 + 16;
  const day = (d) => d && [d.getMonth() + 1, d.getDate()];
  // Monday, January 5, 2026.
  const monday = new Date(2026, 0, 5, 9);

  it('is today on a training day, else the next one, and none without days', () => {
    expect(day(nextDay(program([], { trainingDays: MWF }), monday))).toEqual([1, 5]);
    expect(day(nextDay(program([], { trainingDays: MWF }), new Date(2026, 0, 6, 9)))).toEqual([1, 7]);
    expect(nextDay(program(), monday)).toBeNull();
  });

  it('moves to the next training day once today has one', () => {
    const today = { ...done(1, 1, 11), happenedAt: new Date(2026, 0, 5, 8).toISOString() };
    expect(day(nextDay(program([today], { trainingDays: MWF }), monday))).toEqual([1, 7]);
  });

  it('finishes one workout each training day', () => {
    expect(day(finishDay(MWF, 1, monday))).toEqual([1, 5]);
    expect(day(finishDay(MWF, 4, monday))).toEqual([1, 12]);
    expect(finishDay(null, 4, monday)).toBeNull();
  });
});

it('says how long they were away, from two weeks on', () => {
  const plan = planOf(program([done(1, 1, 11)]));
  const at = Date.parse(plan.lastAt);
  expect(weeksAway(plan, at + 13 * 86400000)).toBeNull();
  expect(weeksAway(plan, at + 15 * 86400000)).toBe(2);
  expect(weeksAway(planOf(program()), at)).toBeNull();
});
