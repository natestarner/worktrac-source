import { expect, it } from 'vitest';
import { REVIEW, createRun, done, end, skip, viewOf } from './timedPlay';
import { doneLines, editRows, exercisesIn, reviewLines, reviewRows, reviewWrites } from './timedReview';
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

it('gives the Watch what it needs to count the exercises done as the player’s finish does', () => {
  // A warm-up, a circuit, sets of one exercise and a cool-down: 5 exercises in 10 steps, one twice in the routine, one done instead.
  const step = (id, exerciseId, over) => ({ id, exerciseId, exerciseName: `E${exerciseId}`, stepMode: 'until_done', ...over });
  const whole = {
    id: 9, name: 'Whole', routineType: 'timed',
    circuits: [{ id: 1, rounds: 2 }, { id: 2, rounds: 3, oneAtATime: true }],
    exercises: [
      step(1, 1, { section: 'warmup' }), step(2, 2, { circuitId: 1 }), step(3, 3, { circuitId: 1, chosen: { exerciseId: 2, exerciseName: 'E2' } }),
      step(4, 4, { circuitId: 2 }), step(5, 1, { section: 'cooldown' }), step(6, 5, { section: 'cooldown' }),
    ],
  };
  let run = createRun({ key: 'k', routineId: 9, steps: watchSteps(whole, 7, exerciseOf), now: T, people: [{ personId: 7, runKey: 'k' }] });
  const counts = () => {
    const { play, state } = watchTimed(run, options);
    // TimedRun.swift#exercisesDone
    const watch = new Set(Object.entries(state.results).filter(([, r]) => !r.skipped || r.saved).map(([i]) => play.steps[i].written ?? play.steps[i].exerciseId)).size;
    return [watch, exercisesIn(doneLines(reviewLines(reviewRows(run, 7))))];
  };
  expect(run.steps).toHaveLength(10);
  const seen = [];
  for (let i = 1; run.status !== REVIEW; i += 1) {
    run = done(run, T + i * 20_000);
    const [watch, player] = counts();
    expect(watch).toBe(player);
    seen.push(player);
  }
  expect(seen.at(-1)).toBe(5);
  // The last exercise and the warm-up's skipped: the warm-up's exercise was still done in the cool-down.
  run = { ...run, results: { ...run.results, 0: { 7: { skipped: true } }, 9: { 7: { skipped: true } } } };
  expect(counts()).toEqual([4, 4]);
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

// Nate, 2026-12-29: numbers changed in the iPhone's review were lost when Save was tapped on the Watch, which saved
// the plan's. The same tap saves the same thing on both.
it('gives the Watch what the review on the iPhone changed, so Save there saves what the review shows', () => {
  // Push-up, plank, push-up done; the second plank skipped in its first seconds; the bench done.
  let run = done(done(start(), T + 40_000), T + 200_000);
  run = done(skip(run, T + 222_000), T + 260_000);
  expect(run.status).toBe(REVIEW);
  const plain = watchTimed(run, options).play;
  // Nothing changed, or only somebody else's: the plan is the one it always was.
  expect(watchTimed({ ...run, review: {} }, options).play).toEqual(plain);
  expect(watchTimed(editRows(run, 8, [0], { weight: 20, reps: 3 }), options).play).toEqual(plain);
  expect(plain.steps.some((s) => 'off' in s || 'on' in s || 'timeSet' in s)).toBe(false);

  let edited = editRows(run, 7, [0], { weight: 25, reps: 12 });
  edited = editRows(edited, 7, [1], { seconds: 45 });
  edited = editRows(edited, 7, [2], { ticked: false });
  edited = editRows(edited, 7, [3], { ticked: true });
  edited = editRows(edited, 7, [4], { weight: 135, reps: 8 });
  const { steps } = watchTimed(edited, options).play;
  expect(steps[0]).toMatchObject({ weight: 25, reps: 12, weightNotRecorded: false, repsNotRecorded: false });
  expect(steps[1]).toMatchObject({ seconds: 45, timeSet: true });
  expect(steps[2]).toMatchObject({ off: true, reps: 15 });
  expect(steps[3]).toMatchObject({ on: true, seconds: 30 });
  expect(steps[4]).toMatchObject({ weight: 135, reps: 8, weightNotRecorded: false, repsNotRecorded: false });
  // The same numbers the iPhone's own Save would send, round for round.
  const writes = reviewWrites(edited, 7, reviewRows(edited, 7, { exerciseOf }));
  expect(writes.map((w) => [w.idempotencyKey, w.weight, w.reps, w.durationSeconds])).toEqual([
    ['review-run-0', 25, 12, null], ['review-run-1', 0, 0, 45], ['review-run-3', 0, 0, 30], ['review-run-4', 135, 8, null],
  ]);
  const saves = (i) => !steps[i].off && (steps[i].on || (run.results[i]?.[7] && !run.results[i][7].skipped));
  expect(steps.map((s, i) => (saves(i) ? [`review-run-${i}`, s.weight, s.reps, s.seconds] : null)).filter(Boolean)).toEqual(
    writes.map((w) => [w.idempotencyKey, w.weight, w.reps, w.durationSeconds]),
  );
});
