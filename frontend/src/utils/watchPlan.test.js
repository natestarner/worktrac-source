import { expect, it } from 'vitest';
import { routineAsDone, stepAsDone } from './stepAlternatives';
import { runsOnWatch, watchExercises, watchPerson } from './watchPlan';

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
  person, color: '#111', unit: 'lb', active: null, routines: [routine], history, session: { id: 90, startedAt: '2026-12-24T10:00:00Z' }, entries: [], exercises, ...over,
});

it('gives each exercise last time’s numbers in this household’s unit, never the workout in progress', () => {
  const { numbers, routines: [{ steps: [squat, plank] }] } = build();
  expect(squat).toMatchObject({ stepId: 11, exerciseId: 1, hold: false, bodyweight: false, target: '100 lb × 5', sets: null, aims: [{ weight: 100, reps: 5 }] });
  expect(plank).toMatchObject({ hold: true, bodyweight: true });
  expect(numbers[1]).toEqual({ last: [{ weight: expect.closeTo(88.2, 0), reps: 8, seconds: null, at: Date.parse('2026-12-20T10:00:00Z') }], today: [] });
  expect(numbers[2]).toMatchObject({ last: [{ weight: 0, reps: 0, seconds: 45 }] });
});

it('starts from the last sets outside a timed routine', () => {
  const lift = (weight, over) => ({ weight, reps: 8, unit: 'lb', ...over });
  const numbers = (...workouts) => build({ history: workouts.map(([sets, ...after], i) => ({
    id: 80 - i, startedAt: `2026-12-${20 - i}T10:00:00Z`, entries: [{ exerciseId: 1, sets }, ...after],
  })) }).numbers[1];
  const timed = [lift(25, { elapsedSeconds: 40 })];
  const after = { exerciseId: 2, sets: [lift(0)] };
  expect(numbers([timed, after], [[lift(45), ...timed]])).toMatchObject({ last: [{ weight: 45 }] });
  expect(numbers([timed, after], [[lift(45), ...timed]]).last).toHaveLength(1);
  expect(numbers([timed])).toMatchObject({ last: [{ weight: 25 }] });
});

it('carries today’s sets, the ones still waiting to sync included, and where the workout is', () => {
  const at = Date.parse('2026-12-24T10:05:00Z');
  const entries = [{ exerciseId: 1, sets: [{ weight: 100, reps: 5, unit: 'lb', loggedAt: '2026-12-24T10:05:00Z', optimistic: true }] }];
  expect(build({ entries }).numbers[1].today).toEqual([{ weight: 100, reps: 5, seconds: null, at }]);
  expect(build({ entries }).workout).toEqual({ startedAt: Date.parse('2026-12-24T10:00:00Z'), at, exerciseId: 1 });
  expect(build({ entries, session: null }).workout).toBe(null);
  expect(build().workout).toBe(null);
});

it('knows a workout is under way from sets that carry no time, as History’s do', () => {
  const entries = [{ exerciseId: 1, sets: [{ weight: 100, reps: 5, unit: 'lb' }] }];
  const startedAt = Date.parse('2026-12-24T10:00:00Z');
  expect(build({ entries }).workout).toEqual({ startedAt, at: startedAt, exerciseId: 1 });
});

it('lists recent exercises, then the other favorites, and starters only for someone new', () => {
  expect(build({ favorites: [2, 5], starters: [9] }).lists).toEqual([{ title: 'Recent', ids: [1, 2] }, { title: 'Favorites', ids: [5] }]);
  expect(build({ history: [], starters: [9] }).lists).toEqual([{ title: 'Start with one of these', ids: [9] }]);
});

it('knows every exercise by its other names and muscles, a hidden twin included', () => {
  const twins = [{ id: 1, name: 'Overhead Press', isGlobal: true, aliases: ['OHP'], primaryMuscles: ['chest'] }, { id: 2, name: 'overhead press', isGlobal: false }, { id: 'temp-exercise-3', name: 'New' }];
  expect(watchExercises(twins)).toEqual([
    { id: 1, name: 'Overhead Press', hold: false, bodyweight: false, aliases: ['OHP'], muscles: ['Chest'], hidden: true },
    { id: 2, name: 'overhead press', hold: false, bodyweight: false, aliases: [], muscles: [] },
  ]);
});

it('has steppers and rest as the person set them, as numbers', () => {
  expect(build()).toMatchObject({ weightStep: 5, secondsStep: 10, rest: true, restTarget: 90 });
});

// A swap on the iPhone that beats the Watch's own can leave every step as it was. The plan must still differ, or it is
// never sent again and the Watch keeps its own exercise (found by the simulator, 2026-12-30).
it('is a new plan after a swap on the iPhone, even one that leaves the steps as they were', () => {
  const active = { run: { key: 'r', routineId: 3 }, index: 0, loggedSteps: [] };
  const swap = (at) => ({ exerciseId: 6, exerciseName: 'Lat Pulldown', trackingType: 'strength', at });
  const before = build({ active: { ...active, swaps: { 0: swap(1000) } } });
  const after = build({ active: { ...active, swaps: { 0: swap(2000) } } });
  expect(after.routines).toEqual(before.routines);
  expect(after.active).not.toEqual(before.active);
  expect(build({ active }).active).not.toHaveProperty('swapsAsOf'); // nothing swapped: the plan is as before
});

// The Watch lists each exercise's sets in its workout. With an exercise in the routine twice, a set that isn't
// saved yet has nothing else to say which step it belongs to.
it('says which step of the routine each of today’s sets was logged at', () => {
  const entries = [{ exerciseId: 1, sets: [
    { id: 70, weight: 100, reps: 5, unit: 'lb' }, { id: 'optimistic-1', weight: 105, reps: 5, unit: 'lb' }, { id: 72, weight: 90, reps: 5, unit: 'lb' },
  ] }];
  const active = { run: { key: 'r', routineId: 3 }, index: 0, loggedSteps: [], sets: [{ id: 70, stepId: 11 }, { id: 'optimistic-1', stepId: 12 }] };
  expect(build({ active, entries }).numbers[1].today.map((set) => set.step)).toEqual([11, 12, undefined]);
  // With no routine under way nothing is said, and the plan is as it was before.
  expect(build({ entries }).numbers[1].today.every((set) => !('step' in set))).toBe(true);
});

it('says where the person is in a routine, only when the Watch can run it', () => {
  const active = { run: { key: 'r', routineId: 3 }, index: 1, loggedSteps: [0] };
  expect(build({ active }).active).toEqual({ run: active.run, index: 1, logged: [0], sets: [], swaps: true, timed: null });
  const timed = { active, playsTimed: true, routines: [{ ...routine, routineType: 'timed' }] };
  expect(build(timed).active).toBe(null); // everyone's, so the iPhone's
  expect(build({ ...timed, timed: { state: {} } }).active.timed).toEqual({ state: {} });
  // Without the timed player it is a routine like any other, as on the iPhone.
  expect(build({ ...timed, playsTimed: false }).routines[0]).toMatchObject({ play: null, steps: [{}, {}] });
});

it('leaves out a routine with an exercise the server doesn’t know yet, and an empty one', () => {
  expect(runsOnWatch({ exercises: [{ exerciseId: 'temp-exercise-1' }] })).toBe(false);
  expect(runsOnWatch({ exercises: [] })).toBe(false);
});

// A timed routine's round, saved without the numbers nobody gave: the Watch's list said "BW × 0", and the next set
// started from that 0.
it('says which of today’s numbers were not recorded, and the time a rep exercise took, and nothing new about any other set', () => {
  const at = Date.parse('2026-12-24T12:00:00Z');
  const set = (over) => ({ id: 1, weight: 0, reps: 0, unit: 'lb', createdAt: '2026-12-24T12:00:00Z', ...over });
  const entries = [{ exerciseId: 1, sets: [
    set({ weightNotRecorded: true, repsNotRecorded: true, elapsedSeconds: 40 }),
    set({ id: 2, weight: 35, repsNotRecorded: true, elapsedSeconds: 40 }),
    set({ id: 3, reps: 12, weightNotRecorded: true }),
    set({ id: 4, weight: 100, reps: 5 }),
    set({ id: 5, durationSeconds: 30, elapsedSeconds: 30 }),
  ] }];
  expect(build({ entries }).numbers[1].today).toEqual([
    { weight: 0, reps: 0, seconds: null, at, id: 1, noWeight: true, noReps: true, took: 40 },
    { weight: 35, reps: 0, seconds: null, at, id: 2, noReps: true, took: 40 },
    { weight: 0, reps: 12, seconds: null, at, id: 3, noWeight: true },
    // As before, to the letter: a Watch app from before these reads the same plan.
    { weight: 100, reps: 5, seconds: null, at, id: 4 },
    { weight: 0, reps: 0, seconds: 30, at, id: 5 },
  ]);
});

it('carries each exercise’s drawing, their own note and the routine’s, and the ids of today’s sets', () => {
  const drawn = [{ ...exercises[0], imageKey: 'barbell-back-squat' }, { ...exercises[1], imageKey: 'icon-dumbbell' }];
  expect(watchExercises(drawn)[0].image).toBe('barbell-back-squat');
  const noted = { ...routine, exercises: [{ ...routine.exercises[0], note: ' Slow down ' }, routine.exercises[1]] };
  const entries = [{ exerciseId: 1, sets: [{ id: 70, weight: 100, reps: 5, unit: 'lb' }, { id: 71, weight: 45, reps: 5, unit: 'kg' }, { id: 'optimistic-1', weight: 1, reps: 1, unit: 'lb' }] }];
  const { numbers, routines: [{ steps }] } = build({ routines: [noted], entries, notes: { 1: 'Elbows in', 9: 'x'.repeat(400) } });
  expect(steps.map((s) => s.note)).toEqual(['Slow down', undefined]);
  expect(numbers[1].note).toBe('Elbows in');
  expect(numbers[9]).toMatchObject({ last: [], today: [] });
  expect(numbers[9].note).toHaveLength(280);
  expect(numbers[1].today.map((s) => s.id)).toEqual([70, undefined, undefined]);
  // Only the queued one waits: the one in kg has no id there because the Watch can't correct it.
  expect(numbers[1].today.map((s) => s.waiting)).toEqual([undefined, undefined, true]);
});

it('sends how many sets a target is and what each starts from, in this household’s unit', () => {
  const t = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: targetWeight == null ? null : 'kg' });
  const steps = [
    { id: 11, exerciseId: 1, ...t(20, 12), targetSetCount: 2, targetSets: [t(20, 12), t(null, 10)] },
    { id: 12, exerciseId: 2, targetSetCount: 3 },
    { id: 13, exerciseId: 1, targetReps: 8, ownTarget: false },
  ];
  const [each, hold, theirs] = build({ routines: [{ ...routine, exercises: steps }] }).routines[0].steps;
  expect(each).toMatchObject({ target: '20 kg×12, 10 reps', sets: 2, aims: [{ weight: expect.closeTo(44.1, 0), reps: 12 }, { weight: null, reps: 10 }] });
  expect(hold).toMatchObject({ target: '3 sets', sets: 3, aims: [{ weight: null, reps: null }] });
  expect(theirs.target).toBeNull();
  expect(theirs.sets).toBeUndefined();
});

// Shown to everyone; filled in only where there is no last time (Nate, 2026-12-28), as on the Log screen.
it('sends a plan’s reps as the target, and starts from them only an exercise never done', () => {
  const plan = { setCount: 3, sets: [{ reps: 6, repsMax: 8 }] };
  const steps = (over) => build({ routines: [{ ...routine, exercises: [{ id: 11, exerciseId: 1, ownTarget: false, plan }].map((s) => stepAsDone(s)) }], ...over }).routines[0].steps[0];
  expect(steps()).toMatchObject({ target: '3 sets · 6–8 reps', sets: 3, aims: [{ weight: null, reps: null }] });
  expect(steps({ history: [] })).toMatchObject({ target: '3 sets · 6–8 reps', sets: 3, aims: [{ weight: null, reps: 6 }] });
});

it('sends a superset’s rounds as each exercise’s sets, and which steps to go around', () => {
  const steps = [
    { id: 11, exerciseId: 1, circuitId: 1, targetWeight: 100, targetReps: 5, targetUnit: 'lb' },
    { id: 12, exerciseId: 2, circuitId: 1 },
    { id: 13, exerciseId: 1, circuitId: 2 },
    { id: 14, exerciseId: 2, circuitId: 3 },
  ];
  const circuits = [{ id: 1, rounds: 3 }, { id: 2, rounds: 4 }, { id: 3, rounds: 1 }];
  const sent = build({ routines: [{ ...routine, circuits, exercises: steps }] }).routines[0].steps;
  expect(sent.map((s) => [s.sets, s.loop, s.target])).toEqual([
    [3, 0, '100 lb × 5'], [3, 0, null], [4, undefined, null], [undefined, undefined, null],
  ]);
});

// A timed routine saved without weights or reps stores 0 for "nobody knew". The Watch offered that as the next set.
it('starts each set from what the Log screen would, where last time left a number out', () => {
  const at = (id, day, sets) => ({ id, startedAt: `2026-12-${day}T10:00:00Z`, entries: [{ exerciseId: 1, sets }] });
  const unknown = { weight: 0, reps: 0, unit: 'lb', weightNotRecorded: true, repsNotRecorded: true };
  const known = { weight: 100, reps: 5, unit: 'lb' };
  const last = (...sessions) => build({ history: sessions, session: null }).numbers[1].last.map((s) => [s.weight, s.reps]);
  // No numbers at all: the workout before it.
  expect(last(at(3, 20, [unknown, unknown]), at(2, 10, [known, { ...known, reps: 4 }]))).toEqual([[100, 5], [100, 4]]);
  // Reps only: its own reps, and the last weight there is.
  expect(last(at(3, 20, [{ ...unknown, reps: 12, repsNotRecorded: false }]), at(2, 10, [known]))).toEqual([[100, 12]]);
  // Never any: what a new exercise starts from.
  expect(last(at(3, 20, [unknown]))).toEqual([[0, 8]]);
});

it('leaves warm-ups out of last time, today and a target’s count', () => {
  const warmup = { weight: 45, reps: 10, unit: 'lb', warmup: true };
  const working = { weight: 100, reps: 5, unit: 'lb' };
  const past = { id: 80, startedAt: '2026-12-20T10:00:00Z', entries: [{ exerciseId: 1, sets: [warmup, working] }] };
  const { numbers } = build({ history: [past], entries: [{ exerciseId: 1, sets: [warmup, { ...working, weight: 105 }] }] });
  expect(numbers[1].last.map((s) => s.weight)).toEqual([100]);
  expect(numbers[1].today.map((s) => s.weight)).toEqual([105]);
});

it('brings warm-ups along, marked, for an exercise in a routine’s warm-up, and counts them at that step', () => {
  const warmup = { weight: 45, reps: 10, unit: 'lb', warmup: true };
  const working = { weight: 100, reps: 5, unit: 'lb' };
  const twice = { ...routine, exercises: [{ id: 10, exerciseId: 1, exerciseName: 'Squat', section: 'warmup' }, ...routine.exercises] };
  const past = (id, day, sets, exerciseId = 1) => ({ id, startedAt: `2026-12-${day}T10:00:00Z`, entries: [{ exerciseId, sets }] });
  const built = build({
    routines: [twice], entries: [{ exerciseId: 1, sets: [warmup] }],
    // The last time without a warm-up: the ones from the time before stand.
    history: [past(81, 21, [working]), past(80, 20, [warmup, { ...working, weight: 95 }])],
    active: { run: { key: 'a', routineId: 3 }, index: 1, loggedSteps: [0], sets: [{ id: 501, stepId: 10, warmup: true }, { id: 502, stepId: 11, warmup: true }, { id: 503, stepId: 11 }] },
  });
  const facts = (sets) => sets.map((s) => [s.weight, s.warmup]);
  expect(facts(built.numbers[1].last)).toEqual([[45, true], [100, undefined]]);
  expect(facts(built.numbers[1].today)).toEqual([[45, true]]);
  expect(built.active.sets.map((s) => s.setId ?? s.id)).toEqual([501, 503]);
  expect(built.routines[0].steps.map((s) => s.warmup)).toEqual([true, undefined, undefined]);
  // Never done as anything else, whatever routines there are.
  expect(facts(build({ history: [past(80, 20, [warmup])] }).numbers[1].last)).toEqual([[45, true]]);
});

it('says what else a step can be done with, and this person’s target for each', () => {
  const press = { exerciseId: 4, exerciseName: 'Leg Press', trackingType: 'strength', note: null };
  const step = { ...routine.exercises[0], targetSetCount: 3, alternatives: [press], alternativeTargets: [{ exerciseId: 4, targetWeight: 180, targetReps: 12, targetUnit: 'lb', targetSetCount: 4 }] };
  const machine = { ...routine, exercises: [step, routine.exercises[1]] };
  const legPress = { id: 4, name: 'Leg Press', trackingType: 'strength', loadType: 'external' };
  const [squat, plank] = build({ exercises: [...exercises, legPress], routines: [machine] }).routines[0].steps;
  expect(squat.others).toEqual([{ exerciseId: 4, sets: 4, aims: [{ weight: 180, reps: 12 }] }]);
  expect(plank).not.toHaveProperty('others');
  // Swapped to one the routine doesn't have: back to its own first.
  const curl = { exerciseId: 2, exerciseName: 'Plank', trackingType: 'duration' };
  const swapped = build({ exercises: [...exercises, legPress], routines: [routineAsDone(machine, { 0: curl })] }).routines[0].steps[0];
  expect(swapped).toMatchObject({ stepId: 11, exerciseId: 2, others: [{ exerciseId: 1, aims: [{ weight: 100, reps: 5 }] }, { exerciseId: 4 }] });
});

// Nate, 2026-12-30, on the Watch's "Next, last time" at the top of + Exercise: "an exercise under it that appears
// pretty random. I think we can just take that functionality out". The plan no longer says what followed an exercise
// last time, so no Watch app, this one or an older one, has anything to put there.
it('never says which exercise came after one last time', () => {
  const { numbers } = build();
  expect(Object.values(numbers).filter((n) => 'then' in n)).toEqual([]);
});
