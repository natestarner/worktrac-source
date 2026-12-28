import { expect, it } from 'vitest';
import { REVIEW, createRun, done, end, viewOf } from './timedPlay';
import { reviewRows, reviewWrites } from './timedReview';
import { isTheirsAlone, watchPlay, watchSteps, watchTimed, watchTimedFor, withWatchState } from './watchTimed';

const exercises = [{ id: 1, name: 'Push-up', loadType: 'bodyweight' }, { id: 2, name: 'Plank', trackingType: 'duration', loadType: 'bodyweight' }, { id: 3, name: 'Bench', loadType: 'external' }];
const exerciseOf = (id) => exercises.find((e) => e.id === Number(id));
const routine = {
  id: 9, name: 'Circuit', routineType: 'timed', rounds: 2, roundRestSeconds: 60, exercises: [
    { id: 21, exerciseId: 1, exerciseName: 'Push-up', stepMode: 'until_done', targetReps: 15, restAfterSeconds: 20 },
    { id: 22, exerciseId: 2, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30 },
    { id: 23, exerciseId: 3, exerciseName: 'Bench', stepMode: 'until_done', section: 'cooldown' },
  ],
};
const options = { personId: 7, unit: 'lb', exerciseOf };
const T = 1_798_113_600_000;
const start = () => createRun({
  key: 'run', routineId: 9, routineName: 'Circuit', steps: watchSteps(routine, 7, exerciseOf), now: T, rounds: 2, roundRest: { seconds: 60 },
  people: [{ personId: 7, runKey: 'run', startedAt: '2026-12-24T12:00:00.000Z' }],
});

it('gives the Watch the player’s own segments, and what each step saves', () => {
  const play = watchPlay(routine, options);
  expect(play.segments.map((s) => [s.kind, s.step, s.seconds])).toEqual([
    ['ready', 0, 10], ['step', 0, null], ['rest', 0, 20], ['step', 1, 30], ['rest', 1, 60],
    ['step', 2, null], ['rest', 2, 20], ['step', 3, 30], ['step', 4, null],
  ]);
  expect(play.steps[0]).toMatchObject({ stepId: 21, round: 1, target: '15 reps', reps: 15, weight: 0, hold: false, weightNotRecorded: false, repsNotRecorded: false });
  expect(play.steps[1]).toMatchObject({ hold: true, seconds: 30, reps: 0 });
  expect(play.steps[4]).toMatchObject({ name: 'Bench', target: null, weightNotRecorded: true, repsNotRecorded: true });
});

it('says where a step is in its own circuit, and which one is coming', () => {
  const several = {
    ...routine,
    circuits: [{ id: 1, name: null, rounds: 2, restAfterSeconds: 90 }, { id: 2, name: 'Core', rounds: 3, oneAtATime: true, roundRestSeconds: 15 }],
    exercises: routine.exercises.slice(0, 2).map((step, i) => ({ ...step, circuitId: i + 1 })).concat(
      { ...routine.exercises[1], id: 24, circuitId: 2 }, routine.exercises[2]),
  };
  const play = watchPlay(several, options);
  expect(play.steps.map((s) => s.turn)).toEqual([
    'Set 1 of 2', 'Set 2 of 2', 'Set 1 of 3', 'Set 2 of 3', 'Set 3 of 3', 'Set 1 of 3', 'Set 2 of 3', 'Set 3 of 3', undefined,
  ]);
  // The Watch's own "Round 2 of 3" counts one circuit's rounds, so it is given none to count.
  expect(play.steps.every((s) => s.round == null)).toBe(true);
  expect(play.segments.filter((s) => s.circuit)).toEqual([{ kind: 'rest', step: 1, seconds: 90, circuit: 'Core' }]);
});

it('counts the sets of a routine’s only exercise as sets', () => {
  const plank = { ...routine, exercises: [routine.exercises[1], routine.exercises[2]] };
  expect(watchPlay(plank, options).steps.map((s) => s.turn)).toEqual(['Set 1 of 2', 'Set 2 of 2', undefined]);
});

it('hands a run to the Watch and takes it back exactly where it was', () => {
  const run = done(start(), T + 40_000);
  expect(withWatchState(run, 7, watchTimed(run, options).state)).toEqual({ ...run, undone: {} });
});

it('takes over what was done on the Watch, keeping a set logged here meanwhile', () => {
  const here = done(start(), T + 40_000);
  here.results[0][7].set = { tempId: 'x' };
  const there = end(done(start(), T + 40_000), T + 80_000);
  const merged = withWatchState(here, 7, watchTimed(there, options).state);
  expect(merged).toMatchObject({ status: REVIEW, endedAt: T + 80_000 });
  expect(merged.results[0][7]).toMatchObject({ seconds: 30, set: { tempId: 'x' } });
  expect(viewOf(merged, T + 90_000).workedMs).toBe(80_000);
  // What the review would now save, under keys the Watch's own save uses too (TimedRun.swift).
  expect(reviewWrites(merged, 7, reviewRows(merged, 7, { exerciseOf })).map((w) => w.idempotencyKey)).toEqual(['review-run-1']);
});

it('leaves a run with someone else in it to the iPhone', () => {
  const run = start();
  expect(isTheirsAlone(run, 7, 'run')).toBe(true);
  expect(isTheirsAlone({ ...run, people: [...run.people, { personId: 8, runKey: 'b', from: 0, to: null }] }, 7, 'run')).toBe(false);
  expect(isTheirsAlone(run, 7, 'other')).toBe(false);
  expect(isTheirsAlone(null, 7, 'run')).toBe(false);
  const both = { ...run, people: [...run.people, { personId: 8, runKey: 'b', from: 0, to: null }] };
  expect(watchTimedFor(run, 'run', options)).toEqual(watchTimed(run, options));
  expect(watchTimedFor(run, 'run', { ...options, following: true }).follows).toBe(true);
  expect(watchTimedFor(both, 'run', options)).toMatchObject({ follows: true, state: { seg: 0 } });
  expect(watchTimedFor({ ...both, people: [{ ...run.people[0], away: true }, both.people[1]] }, 'run', options)).toBeNull();
  expect(watchTimedFor(null, 'run', options)).toBeNull();
});
