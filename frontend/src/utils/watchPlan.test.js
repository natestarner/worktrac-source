import { expect, it } from 'vitest';
import { runsOnWatch, watchPerson } from './watchPlan';

const person = { id: 7, name: 'Sam', weightIncrement: '5.0', durationIncrementSeconds: 10 };
const exercises = [{ id: 1, name: 'Squat', trackingType: 'strength', loadType: 'external' }, { id: 2, name: 'Plank', trackingType: 'duration', loadType: 'bodyweight' }];
const routine = {
  id: 3, name: 'Legs', family: true, exercises: [
    { id: 11, exerciseId: 1, exerciseName: 'Squat', targetWeight: 100, targetReps: 5, targetUnit: 'lb' },
    { id: 12, exerciseId: 2, exerciseName: 'Plank' },
  ],
};
const history = [
  { id: 90, startedAt: '2026-12-24T10:00:00Z', entries: [{ exerciseId: 1, sets: [{ weight: 95, reps: 5, unit: 'lb' }] }] },
  { id: 80, startedAt: '2026-12-20T10:00:00Z', entries: [{ exerciseId: 1, sets: [{ weight: 40, reps: 8, unit: 'kg', createdAt: '2026-12-20T10:00:00Z' }] }, { exerciseId: 2, sets: [{ weight: 0, reps: 0, durationSeconds: 45, unit: 'lb' }] }] },
];
const build = (over = {}) => watchPerson({
  person, color: '#111', unit: 'lb', active: null, routines: [routine], history, liveSessionId: 90, entries: [], exercises, ...over,
});

it('gives each step last time’s numbers in this household’s unit, never the workout in progress', () => {
  const [squat, plank] = build().routines[0].steps;
  expect(squat).toMatchObject({ stepId: 11, hold: false, bodyweight: false, target: '100 lb × 5', today: [] });
  expect(squat.last).toEqual([{ weight: expect.closeTo(88.2, 0), reps: 8, seconds: null, at: Date.parse('2026-12-20T10:00:00Z') }]);
  expect(plank).toMatchObject({ hold: true, bodyweight: true, last: [{ weight: 0, reps: 0, seconds: 45 }] });
});

it('carries today’s sets, the ones still waiting to sync included', () => {
  const entries = [{ exerciseId: 1, sets: [{ weight: 100, reps: 5, unit: 'lb', loggedAt: '2026-12-24T10:05:00Z', optimistic: true }] }];
  expect(build({ entries }).routines[0].steps[0].today).toEqual([{ weight: 100, reps: 5, seconds: null, at: Date.parse('2026-12-24T10:05:00Z') }]);
});

it('has steppers and rest as the person set them, as numbers', () => {
  expect(build()).toMatchObject({ weightStep: 5, secondsStep: 10, rest: true, restTarget: 90 });
});

it('says where the person is in a routine, only when the Watch can run it', () => {
  const active = { run: { key: 'r', routineId: 3 }, index: 1, loggedSteps: [0] };
  expect(build({ active }).active).toEqual({ run: active.run, index: 1, logged: [0] });
  expect(build({ active, routines: [{ ...routine, routineType: 'timed' }] })).toMatchObject({ active: null, routines: [] });
});

it('leaves out a routine with an exercise the server doesn’t know yet, and an empty one', () => {
  expect(runsOnWatch({ exercises: [{ exerciseId: 'temp-exercise-1' }] })).toBe(false);
  expect(runsOnWatch({ exercises: [] })).toBe(false);
});
