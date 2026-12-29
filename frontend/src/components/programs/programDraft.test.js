import { describe, expect, it } from 'vitest';
import {
  MAX_PROGRAM_WORKOUTS,
  addWeek,
  addWorkouts,
  canDuplicate,
  carryReplaced,
  draftFromProgram,
  dropRow,
  duplicateWeek,
  filledWeeks,
  hasOwnTargets,
  isProgramDraftDirty,
  isUsableProgramDraft,
  moveToWeek,
  moveWeek,
  programRequest,
  putBackWeek,
  putBackWorkout,
  removeWeek,
  removeWorkout,
  rowOf,
  setTimesAround,
  setWeekWords,
  setWorkoutTargets,
  stepRow,
  swapRequest,
  swapRow,
} from './programDraft';

const PROGRAM = {
  id: 9,
  name: 'Strong at Home',
  note: null,
  timesAround: 3,
  workouts: [
    { id: 11, week: 1, routineId: 1, name: 'Legs' },
    { id: 12, week: 1, routineId: 2, name: 'Push' },
    { id: 13, week: 2, routineId: 1, name: 'Legs' },
  ],
};
const held = () => draftFromProgram(PROGRAM);
const names = (d) => d.weeks.map((w) => w.rows.map((r) => r.name));
const keyOf = (d, week, row) => d.weeks[week].rows[row].key;

it('starts a new one with an empty week, and nothing to lose', () => {
  const draft = draftFromProgram(null);
  expect(names(draft)).toEqual([[]]);
  expect(isProgramDraftDirty(draft)).toBe(false);
  expect(isUsableProgramDraft(draft)).toBe(true);
});

it('saves back exactly what it was opened with', () => {
  expect(isProgramDraftDirty(held())).toBe(false);
  expect(programRequest(held())).toEqual({
    name: 'Strong at Home',
    note: null,
    timesAround: 3,
    workouts: [
      { id: 11, week: 1, routineId: 1 },
      { id: 12, week: 1, routineId: 2 },
      { id: 13, week: 2, routineId: 1 },
    ],
  });
});

it('adds routines in the order they were ticked, as new workouts, and stops at the limit', () => {
  const draft = addWorkouts(held(), held().weeks[1].key, [{ id: 3, name: 'Pull' }, { id: 2, name: 'Push' }]);
  expect(names(draft)).toEqual([['Legs', 'Push'], ['Legs', 'Pull', 'Push']]);
  expect(programRequest(draft).workouts[3]).toEqual({ week: 2, routineId: 3 });
  expect(isProgramDraftDirty(draft)).toBe(true);

  const many = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: `R${i}` }));
  const full = addWorkouts(held(), held().weeks[0].key, many);
  expect(programRequest(full).workouts).toHaveLength(MAX_PROGRAM_WORKOUTS);
  expect(canDuplicate(full, full.weeks[1].key)).toBe(false);
  expect(addWorkouts(held(), 'gone', many)).toEqual(held());
});

describe('moving a workout', () => {
  it('keeps its id, so what people did in it stays theirs', () => {
    const draft = moveToWeek(held(), keyOf(held(), 0, 0), held().weeks[1].key);
    expect(names(draft)).toEqual([['Push'], ['Legs', 'Legs']]);
    expect(programRequest(draft).workouts).toEqual([
      { id: 12, week: 1, routineId: 2 },
      { id: 13, week: 2, routineId: 1 },
      { id: 11, week: 2, routineId: 1 },
    ]);
  });

  it('drops where it was let go, in its own week or another', () => {
    const d = held();
    const ids = (x) => x.weeks.map((w) => w.rows.map((r) => r.id));
    expect(ids(dropRow(d, keyOf(d, 0, 0), keyOf(d, 0, 1)))).toEqual([[12, 11], [13]]);
    expect(ids(dropRow(d, keyOf(d, 0, 0), keyOf(d, 1, 0)))).toEqual([[12], [13, 11]]);
    expect(ids(dropRow(d, keyOf(d, 1, 0), keyOf(d, 0, 0)))).toEqual([[13, 11, 12], []]);
  });

  it('steps one place at a time, across the edge of a week, and stops at the ends', () => {
    const d = held();
    const key = keyOf(d, 0, 1);
    const over = stepRow(d, key, 1);
    expect(names(over)).toEqual([['Legs'], ['Push', 'Legs']]);
    expect(names(stepRow(over, key, -1))).toEqual(names(d));
    expect(stepRow(d, keyOf(d, 0, 0), -1)).toBe(d);
    const empty = addWeek(d);
    expect(names(stepRow(empty, keyOf(d, 1, 0), 1))).toEqual([['Legs', 'Push'], [], ['Legs']]);
  });
});

it('duplicates a week as new workouts, right after it', () => {
  const draft = duplicateWeek(held(), held().weeks[0].key);
  expect(names(draft)).toEqual([['Legs', 'Push'], ['Legs', 'Push'], ['Legs']]);
  expect(programRequest(draft).workouts.map((w) => w.id)).toEqual([11, 12, undefined, undefined, 13]);
  const keys = draft.weeks.flatMap((w) => [w.key, ...w.rows.map((r) => r.key)]);
  expect(new Set(keys).size).toBe(keys.length);
});

it('moves and removes a week, and always leaves one', () => {
  const d = held();
  expect(names(moveWeek(d, d.weeks[1].key, -1))).toEqual([['Legs'], ['Legs', 'Push']]);
  expect(moveWeek(d, d.weeks[1].key, 1)).toBe(d);
  const one = removeWeek(d, d.weeks[0].key);
  expect(names(one)).toEqual([['Legs']]);
  expect(removeWeek(one, one.weeks[0].key)).toBe(one);
});

it('undoes a remove without losing what changed since', () => {
  const was = held();
  const key = keyOf(was, 0, 0);
  const since = addWorkouts(removeWorkout(was, key), was.weeks[0].key, [{ id: 3, name: 'Pull' }]);
  expect(names(putBackWorkout(since, was, key))).toEqual([['Legs', 'Push', 'Pull'], ['Legs']]);
  expect(putBackWorkout(was, was, key)).toBe(was);

  const week = was.weeks[0].key;
  expect(names(putBackWeek(addWeek(removeWeek(was, week)), was, week))).toEqual([['Legs', 'Push'], ['Legs'], []]);
  // The week it was in has gone too: the last one takes it.
  expect(names(putBackWorkout(removeWeek(removeWorkout(was, key), week), was, key))).toEqual([['Legs', 'Legs']]);
});

it('counts the weeks somebody will do, and keeps the times around in range', () => {
  expect(filledWeeks(addWeek(held()))).toBe(2);
  expect(setTimesAround(held(), 0).timesAround).toBe(1);
  expect(setTimesAround(held(), 11).timesAround).toBe(10);
});

it('swaps one row in the builder, and every one from the program page, keeping their ids', () => {
  const d = held();
  expect(names(swapRow(d, keyOf(d, 0, 0), { id: 3, name: 'Pull' }))).toEqual([['Pull', 'Push'], ['Legs']]);
  expect(swapRequest(PROGRAM, 1, 3).workouts).toEqual([
    { id: 11, week: 1, routineId: 3 },
    { id: 12, week: 1, routineId: 2 },
    { id: 13, week: 2, routineId: 3 },
  ]);
});

it('never reads a draft another build kept in a shape it does not know', () => {
  for (const bad of [null, 5, {}, { name: 'x' }, { ...held(), weeks: [] }, { ...held(), weeks: [{ key: 1 }] }, { ...held(), note: null }]) {
    expect(isUsableProgramDraft(bad)).toBe(false);
    expect(isProgramDraftDirty(bad)).toBe(false);
  }
});

describe('week names and targets of their own', () => {
  const TARGETS = [{ stepId: 5, targetReps: 5, targetSetCount: 5 }];
  const PLAN = [{ stepId: 5, setCount: 5, sets: [{ reps: 5, repsMax: null }] }]; // the same numbers, as the plan has them
  const NAMED = {
    ...PROGRAM,
    weeks: [{ week: 2, name: 'Easy week', note: null }],
    workouts: [{ ...PROGRAM.workouts[0], targets: TARGETS, plan: PLAN }, { ...PROGRAM.workouts[1], targets: null, plan: PLAN }, PROGRAM.workouts[2]],
  };

  it('saves back what it was opened with, and never somebody else’s targets', () => {
    const draft = draftFromProgram(NAMED);
    expect(isProgramDraftDirty(draft)).toBe(false);
    expect(draft.weeks[0].rows[0]).not.toHaveProperty('planned');
    expect(draft.weeks[0].rows[1].planned).toEqual(PLAN);
    expect(programRequest(draft)).toMatchObject({
      weeks: [{ week: 2, name: 'Easy week', note: null }],
      workouts: [{ id: 11, week: 1, routineId: 1, targets: TARGETS }, { id: 12, week: 1, routineId: 2 }, { id: 13, week: 2, routineId: 1 }],
    });
    expect(programRequest(draft).workouts[1]).not.toHaveProperty('targets');
    // A copy of the week is new to the server, so it brings the plan along.
    const twice = programRequest(duplicateWeek(draft, draft.weeks[0].key)).workouts;
    expect(twice.map((w) => w.plan)).toEqual([undefined, undefined, undefined, PLAN, undefined]);
  });

  it('says nothing of names a list from before them knew nothing of, until one is given', () => {
    expect(programRequest(held())).not.toHaveProperty('weeks');
    const named = setWeekWords(held(), held().weeks[1].key, { name: ' Build ' });
    expect(isProgramDraftDirty(named)).toBe(true);
    expect(programRequest(named).weeks).toEqual([{ week: 2, name: 'Build', note: null }]);
  });

  it('a week’s name moves, copies and goes with it', () => {
    const draft = draftFromProgram(NAMED);
    const [first, easy] = draft.weeks.map((w) => w.key);
    expect(programRequest(moveWeek(draft, easy, -1)).weeks).toEqual([{ week: 1, name: 'Easy week', note: null }]);
    expect(programRequest(duplicateWeek(draft, easy)).weeks.map((w) => w.week)).toEqual([2, 3]);
    expect(programRequest(removeWeek(draft, easy)).weeks).toEqual([]);
    expect(programRequest(duplicateWeek(draft, first)).workouts[2]).toEqual({ week: 2, routineId: 1, targets: TARGETS });
  });

  it('an exercise replaced in its routine keeps each week’s sets and reps, never the weight', () => {
    const heavy = { stepId: 5, targetWeight: 185, targetUnit: 'lb', targetReps: 5, targetRepsMax: 8, targetSets: null, targetSetCount: 5 };
    const weights = { stepId: 5, targetWeight: 95, targetUnit: 'lb', targetReps: null };
    const other = { stepId: 6, targetReps: 12 };
    const draft = draftFromProgram({
      ...PROGRAM,
      workouts: [{ ...PROGRAM.workouts[0], targets: [heavy, other] }, { ...PROGRAM.workouts[1], targets: [heavy] }, { ...PROGRAM.workouts[2], targets: [weights], plan: PLAN }],
    });
    const next = carryReplaced(draft, 1, [{ from: 5, to: 50, repsCarry: true }]);
    const [first, second, third] = programRequest(next).workouts;
    expect(first.targets).toEqual([{ ...heavy, stepId: 50, targetWeight: null, targetUnit: null }, other]);
    expect(second.targets).toEqual([heavy]); // another routine's
    expect(third.targets).toEqual([]);
    expect(rowOf(next, keyOf(next, 1, 0)).planned).toEqual([{ ...PLAN[0], stepId: 50 }]);
    // The server has done the same to what is saved, so there is nothing to save; a change already made still is one.
    expect(isProgramDraftDirty(next)).toBe(false);
    expect(isProgramDraftDirty(carryReplaced({ ...draft, name: 'New' }, 1, [{ from: 5, to: 50, repsCarry: true }]))).toBe(true);

    const hold = carryReplaced(draft, 1, [{ from: 5, to: 50, repsCarry: false }]);
    expect(programRequest(hold).workouts[0].targets[0]).toMatchObject({ stepId: 50, targetReps: null, targetSetCount: 5 });
    expect(rowOf(hold, keyOf(hold, 1, 0)).planned).toEqual([{ stepId: 50, setCount: 5, sets: [] }]);
  });

  it('has targets of its own only at steps the routine still has', () => {
    const row = { targets: TARGETS };
    expect(hasOwnTargets(row, { exercises: [{ id: 5 }] })).toBe(true);
    expect(hasOwnTargets(row, { exercises: [{ id: 6 }] })).toBe(false);
    expect(hasOwnTargets(row, undefined)).toBe(true); // a list not here yet
    expect(hasOwnTargets({}, { exercises: [{ id: 5 }] })).toBe(false);
  });

  it('another routine starts with its own', () => {
    const draft = draftFromProgram(NAMED);
    const swapped = programRequest(swapRow(draft, keyOf(draft, 0, 0), { id: 4, name: 'Pull' }));
    expect(swapped.workouts[0]).toEqual({ id: 11, week: 1, routineId: 4 });
    expect(swapRequest(NAMED, 1, 4).workouts[0]).toEqual({ id: 11, week: 1, routineId: 4 });
    const cleared = setWorkoutTargets(draft, keyOf(draft, 0, 0), []);
    expect(programRequest(cleared).workouts[0].targets).toEqual([]);
  });
});
