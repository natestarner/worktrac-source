import { describe, expect, it } from 'vitest';
import { appendExercises, draftForProgram, heldEdit, isDraftDirty, setDraftName } from '../routines/routineDraft';
import {
  MAX_PROGRAM_WORKOUTS,
  addRoutine,
  addWorkouts,
  asWeeks,
  carryReplaced,
  changeRoutine,
  changedSinceOpened,
  changedRoutines,
  copyIntoRest,
  copyWeekInto,
  copyWorkoutInto,
  draftFromProgram,
  draftRoutines,
  dropRow,
  duplicateRequest,
  editedRoutine,
  filledWeeks,
  hasOwnTargets,
  isProgramDraftDirty,
  isUsableProgramDraft,
  isWaitingFor,
  moveToWeek,
  moveWeek,
  programRequest,
  putBackLength,
  putBackWeek,
  putBackWorkout,
  removeWeek,
  removeWorkout,
  rowOf,
  setWeekCount,
  setWeekWords,
  setWorkoutTargets,
  stepRow,
  swapRequest,
  swapRow,
  weeksToCopy,
  workoutCount,
} from './programDraft';

const PROGRAM = {
  id: 9,
  name: 'Strong at Home',
  note: null,
  timesAround: 1,
  workouts: [
    { id: 11, week: 1, routineId: 1, name: 'Legs' },
    { id: 12, week: 1, routineId: 2, name: 'Push' },
    { id: 13, week: 2, routineId: 1, name: 'Legs' },
  ],
};
const held = () => draftFromProgram(PROGRAM);
const names = (d) => d.weeks.map((w) => w.rows.map((r) => r.name));
const longer = (d, by = 1) => setWeekCount(d, d.weeks.length + by);
const keysOf = (d) => d.weeks.flatMap((w) => [w.key, ...w.rows.map((r) => r.key)]);
const keyOf = (d, week, row) => d.weeks[week].rows[row].key;

it('starts a new one with four weeks to fill, and nothing to lose', () => {
  const draft = draftFromProgram(null);
  expect(names(draft)).toEqual([[], [], [], []]);
  expect(isProgramDraftDirty(draft)).toBe(false);
  expect(isUsableProgramDraft(draft)).toBe(true);
});

it('saves back exactly what it was opened with', () => {
  expect(isProgramDraftDirty(held())).toBe(false);
  expect(programRequest(held())).toEqual({
    name: 'Strong at Home',
    note: null,
    timesAround: 1,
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

  const many = Array.from({ length: 400 }, (_, i) => ({ id: i + 1, name: `R${i}` }));
  const full = addWorkouts(held(), held().weeks[0].key, many);
  expect(programRequest(full).workouts).toHaveLength(MAX_PROGRAM_WORKOUTS);
  // Nothing of a copy that doesn't fit, rather than some of it.
  expect(copyWeekInto(full, full.weeks[0].key, [full.weeks[1].key])).toBe(full);
  expect(copyWorkoutInto(full, keyOf(full, 0, 0), [full.weeks[1].key])).toBe(full);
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
    const empty = longer(d);
    expect(names(stepRow(empty, keyOf(d, 1, 0), 1))).toEqual([['Legs', 'Push'], [], ['Legs']]);
  });
});

describe('duplicating', () => {
  const unique = (d) => expect(new Set(keysOf(d)).size).toBe(keysOf(d).length);

  it('puts a week in place of the ones picked, as new workouts', () => {
    const d = longer(held());
    const draft = copyWeekInto(d, d.weeks[0].key, [d.weeks[1].key, d.weeks[2].key]);
    expect(names(draft)).toEqual([['Legs', 'Push'], ['Legs', 'Push'], ['Legs', 'Push']]);
    expect(programRequest(draft).workouts.map((w) => w.id)).toEqual([11, 12, undefined, undefined, undefined, undefined]);
    unique(draft);
  });

  it('adds one routine to the weeks picked, its own included', () => {
    const d = held();
    const draft = copyWorkoutInto(d, keyOf(d, 0, 1), d.weeks.map((w) => w.key));
    expect(names(draft)).toEqual([['Legs', 'Push', 'Push'], ['Legs', 'Push']]);
    expect(programRequest(draft).workouts.map((w) => w.id)).toEqual([11, 12, undefined, 13, undefined]);
    unique(draft);
  });

  it('fills every empty week after the first ones, in turn', () => {
    const d = longer(held(), 3);
    expect(weeksToCopy(d)).toBe(2);
    const draft = copyIntoRest(d);
    expect(names(draft)).toEqual([['Legs', 'Push'], ['Legs'], ['Legs', 'Push'], ['Legs'], ['Legs', 'Push']]);
    unique(draft);
    // Not offered with nothing empty, nothing yet, or a filled week after a gap.
    expect(weeksToCopy(draft)).toBe(0);
    expect(weeksToCopy(draftFromProgram(null))).toBe(0);
    expect(weeksToCopy(moveWeek(longer(held()), d.weeks[1].key, 1))).toBe(0);
  });
});

describe('the length', () => {
  it('adds empty weeks, takes the last ones away, and stays in range', () => {
    expect(names(setWeekCount(held(), 4))).toEqual([['Legs', 'Push'], ['Legs'], [], []]);
    expect(names(setWeekCount(held(), 1))).toEqual([['Legs', 'Push']]);
    expect(setWeekCount(held(), 0).weeks).toHaveLength(1);
    expect(setWeekCount(held(), 60).weeks).toHaveLength(52);
    expect(filledWeeks(longer(held()))).toBe(2);
    const d = held();
    expect(setWeekCount(d, 2)).toBe(d);
  });

  it('undoes a shorter one without losing what changed since', () => {
    const was = held();
    const since = longer(setWeekCount(was, 1)); // longer again: that empty week makes way
    expect(names(putBackLength(since, was))).toEqual([['Legs', 'Push'], ['Legs']]);
    const filled = addWorkouts(since, since.weeks[1].key, [{ id: 3, name: 'Pull' }]);
    expect(names(putBackLength(filled, was))).toEqual([['Legs', 'Push'], ['Pull'], ['Legs']]);
    expect(putBackLength(was, was)).toBe(was);
  });
});

// Nate, 2026-12-30: "how would you do week 1 twice? Wouldn't that just be week 2?" So the builder only knows weeks.
describe('a program made to go around several times', () => {
  const THREE = { ...PROGRAM, timesAround: 3 };

  it('opens with every week written out, the first time around keeping its workouts', () => {
    const draft = draftFromProgram(THREE);
    expect(names(draft)).toEqual([['Legs', 'Push'], ['Legs'], ['Legs', 'Push'], ['Legs'], ['Legs', 'Push'], ['Legs']]);
    expect(isProgramDraftDirty(draft)).toBe(false);
    const request = programRequest(draft);
    expect(request.timesAround).toBe(1);
    expect(request.workouts.map((w) => w.id).slice(0, 4)).toEqual([11, 12, 13, undefined]);
    expect(new Set(keysOf(draft)).size).toBe(keysOf(draft).length);
  });

  it('writes out as many whole times as a program can hold', () => {
    const year = { ...THREE, timesAround: 10, workouts: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, week: i + 1, routineId: 1, name: 'Legs' })) };
    expect(draftFromProgram(year).weeks).toHaveLength(48);
    const daily = { ...THREE, timesAround: 10, workouts: Array.from({ length: 100 }, (_, i) => ({ id: i + 1, week: 1, routineId: 1, name: 'Legs' })) };
    expect(workoutCount(draftFromProgram(daily))).toBe(300);
  });

  it('writes out a draft kept from before, with its changes', () => {
    const kept = { ...held(), timesAround: 2, name: 'Stronger' };
    expect(asWeeks(kept)).toMatchObject({ timesAround: 1, name: 'Stronger' });
    expect(asWeeks(kept).weeks).toHaveLength(4);
    expect(isProgramDraftDirty(asWeeks(kept))).toBe(true);
  });

  it('keeps its shape when only a routine is swapped from the program’s page', () => {
    expect(swapRequest(THREE, 1, { id: 3 })).toMatchObject({ timesAround: 3, workouts: [{ id: 11, routineId: 3 }, { id: 12, routineId: 2 }, { id: 13, routineId: 3 }] });
  });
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
  expect(names(putBackWeek(longer(removeWeek(was, week)), was, week))).toEqual([['Legs', 'Push'], ['Legs'], []]);
  // The week it was in has gone too: the last one takes it.
  expect(names(putBackWorkout(removeWeek(removeWorkout(was, key), week), was, key))).toEqual([['Legs', 'Legs']]);
});

it('swaps one row in the builder, and every one from the program page, keeping their ids', () => {
  const d = held();
  expect(names(swapRow(d, keyOf(d, 0, 0), { id: 3, name: 'Pull' }))).toEqual([['Pull', 'Push'], ['Legs']]);
  expect(swapRequest(PROGRAM, 1, { id: 3 }).workouts).toEqual([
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
    const twice = programRequest(copyWeekInto(draft, draft.weeks[0].key, [draft.weeks[1].key])).workouts;
    expect(twice.map((w) => w.plan)).toEqual([undefined, undefined, undefined, PLAN]);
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
    expect(programRequest(copyWeekInto(draft, easy, [first])).weeks.map((w) => w.week)).toEqual([1, 2]);
    expect(programRequest(removeWeek(draft, easy)).weeks).toEqual([]);
    // A week with a name of its own keeps it.
    const copied = programRequest(copyWeekInto(draft, first, [easy]));
    expect(copied.weeks).toEqual([{ week: 2, name: 'Easy week', note: null }]);
    expect(copied.workouts[2]).toEqual({ week: 2, routineId: 1, targets: TARGETS });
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
    expect(swapRequest(NAMED, 1, { id: 4 }).workouts[0]).toEqual({ id: 11, week: 1, routineId: 4 });
    const cleared = setWorkoutTargets(draft, keyOf(draft, 0, 0), []);
    expect(programRequest(cleared).workouts[0].targets).toEqual([]);
  });
});

// Nate, 2026-12-30: "If you edit a routine inside a program, it just edits that specific program's instance".
describe('a routine changed before the program is saved', () => {
  const LEGS = { id: 1, name: 'Legs', family: true, editable: false, programId: null, exercises: [{ id: 100, exerciseId: 5, exerciseName: 'Squat', targetReps: 8, targetRepsMax: null }] };
  const exerciseOf = (id) => ({ id, name: id === 5 ? 'Squat' : 'Lunge' });
  const changed = (d = held()) => changeRoutine(d, heldEdit(setDraftName(appendExercises(draftForProgram(LEGS), [6]), 'Leg Day'), LEGS, 'lb', exerciseOf));

  it('goes with the program’s save, in every week, with an id for each new step', () => {
    const draft = changed();
    expect(names(draft)).toEqual([['Leg Day', 'Push'], ['Leg Day']]);
    expect(isProgramDraftDirty(draft)).toBe(true);
    const [routine] = draftRoutines(draft, [LEGS]);
    expect(routine).toMatchObject({ id: 1, name: 'Leg Day', exercises: [{ id: 100, exerciseName: 'Squat' }, { exerciseName: 'Lunge' }] });
    const step = routine.exercises[1].id;
    expect(step).toBeLessThan(0);
    const request = programRequest(setWorkoutTargets(draft, keyOf(draft, 1, 0), [{ stepId: step, targetReps: 12 }]));
    expect(request.routines).toEqual([{ routineId: 1, changes: expect.objectContaining({ name: 'Leg Day', family: false }) }]);
    expect(request.routines[0].changes.exercises.map((s) => [s.id, s.exerciseId])).toEqual([[100, 5], [step, 6]]);
    expect(request.workouts[2].targets).toEqual([expect.objectContaining({ stepId: step, targetReps: 12 })]);
  });

  // Nate, 2026-12-31: the person's own routine is never hidden behind the version a program has of it.
  it('can stand beside the person’s own, which can be changed there too', () => {
    const own = { ...LEGS, takes: null };
    const both = addWorkouts(changed(), changed().weeks[1].key, [own]);
    const id = both.weeks[1].rows[1].routineId;
    expect(id).toBeLessThan(0);
    expect(names(both)).toEqual([['Leg Day', 'Push'], ['Leg Day', 'Legs']]);
    expect(draftRoutines(both, [LEGS]).map((r) => [r.id, r.name])).toEqual([[id, 'Legs'], [1, 'Leg Day']]);
    expect(programRequest(both).routines).toEqual([expect.objectContaining({ routineId: 1, changes: expect.any(Object) }), { routineId: 1, namedAs: id }]);

    const listed = draftRoutines(both, [LEGS])[0];
    const edited = changeRoutine(both, heldEdit(setDraftName(draftForProgram(listed), 'Light Legs'), listed, 'lb', exerciseOf));
    expect(names(edited)).toEqual([['Leg Day', 'Push'], ['Leg Day', 'Light Legs']]);
    expect(programRequest(edited).routines[1]).toMatchObject({ routineId: 1, namedAs: id, changes: { name: 'Light Legs' } });

    const swapped = swapRow(changed(), keyOf(changed(), 0, 0), own);
    expect(swapped.weeks[0].rows[0]).toMatchObject({ name: 'Legs', routineId: expect.any(Number) });
    expect(swapped.weeks[0].rows[0].routineId).toBeLessThan(0);
    const [{ routineId: named }] = swapRequest(PROGRAM, 1, own).workouts;
    expect(swapRequest(PROGRAM, 1, own).routines).toEqual([{ routineId: 1, namedAs: named }]);
  });

  it('is kept across a reload, and opens again as it was left', () => {
    const draft = JSON.parse(JSON.stringify(changed()));
    expect(isUsableProgramDraft(draft)).toBe(true);
    expect(isDraftDirty(draft.changed[1].draft)).toBe(false);
    expect(draft.changed[1].draft.name).toBe('Leg Day');
    expect(isWaitingFor(draft, 1)).toBe(true);
    expect(isWaitingFor(draft, 3)).toBe(false);
  });

  it('isn’t sent once the routine is out of the program', () => {
    const draft = swapRow(swapRow(changed(), keyOf(held(), 0, 0), { id: 2, name: 'Push' }), keyOf(held(), 1, 0), { id: 2, name: 'Push' });
    expect(programRequest(draft).routines).toBeUndefined();
  });
});

describe('a duplicate', () => {
  it('is a new program with the same weeks and their numbers, and nothing tied to what was done', () => {
    const targets = [{ stepId: 5, targetReps: 7 }];
    const program = {
      id: 9, name: 'Strong', note: 'Go', timesAround: 1, weeks: [{ week: 2, name: 'Easy', note: null }],
      workouts: [{ id: 1, week: 1, routineId: 4, name: 'Push', targets }, { id: 2, week: 2, routineId: 4, name: 'Push', targets: [] }],
    };
    expect(duplicateRequest(program, [program, { name: 'strong (copy)' }])).toEqual({
      name: 'Strong (copy 2)', note: 'Go', timesAround: 1, copyOf: 9, weeks: [{ week: 2, name: 'Easy', note: null }],
      workouts: [{ week: 1, routineId: 4, targets }, { week: 2, routineId: 4, targets: [] }],
    });
  });
});

describe('a routine added from the Routines tab', () => {
  const listed = { id: 1, name: 'Push', exercises: [{ id: 10, exerciseId: 7, exerciseName: 'Row' }] };
  const draft = draftFromProgram({ id: 9, name: 'Strong', timesAround: 1, workouts: [{ id: 1, week: 1, routineId: 4, name: 'Push' }] });
  const add = (own) => addRoutine(draft, draft.weeks[0].key, listed, { routines: [listed], everyRoutine: [listed, own] });

  it('is the copy the program has, while that is the same', () => {
    const next = add({ ...listed, id: 4, programId: 9, listedRoutineId: 1 });
    expect(next.weeks[0].rows.map((r) => r.routineId)).toEqual([4, 4]);
  });

  it('is a second copy beside one changed in the program', () => {
    const next = add({ ...listed, id: 4, programId: 9, listedRoutineId: 1, exercises: [] });
    const [, added] = next.weeks[0].rows;
    expect(added.routineId).toBeLessThan(0);
    expect(next.again[added.routineId]).toBe(1);
  });
});

// One person on one device was asked whether to save over their own change (Duet, 2027-01-01, R03).
describe('a routine edited from inside the builder', () => {
  const legs = { id: 11, week: 1, routineId: 1, name: 'Legs', targets: [{ stepId: 5, targetWeight: 20, targetReps: null }] };
  const push = { id: 12, week: 1, routineId: 2, name: 'Push', targets: [{ stepId: 8, targetReps: 5 }] };
  const program = (workouts, over) => ({ id: 3, name: 'Plan', note: null, timesAround: 1, workouts, ...over });
  const draft = { ...draftFromProgram(program([legs, push])), name: 'Renamed' };
  const moved = { ...legs, targets: [] }; // as the server leaves them once its exercise is gone

  it('is not somebody else’s change, whatever became of its targets', () => {
    expect(changedSinceOpened(draft, program([moved, push]))).toBe(true);
    expect(changedSinceOpened(editedRoutine(draft, 1), program([moved, push]))).toBe(false);
    expect(changedSinceOpened(editedRoutine(draft, 1), program([legs, push]))).toBe(false);
  });

  it('hides nothing else: another routine’s targets, a name, a week, or another routine in its place', () => {
    const edited = editedRoutine(draft, 1);
    expect(changedSinceOpened(edited, program([moved, { ...push, targets: [] }]))).toBe(true);
    expect(changedSinceOpened(edited, program([moved, push], { name: 'Theirs' }))).toBe(true);
    expect(changedSinceOpened(edited, program([moved, { ...push, week: 2 }]))).toBe(true);
    expect(changedSinceOpened(edited, program([{ ...moved, routineId: 9 }, push]))).toBe(true);
  });

  it('leaves the draft of another program alone', () => {
    expect(editedRoutine(draft, 99)).toBe(draft);
    expect(isProgramDraftDirty(editedRoutine(draftFromProgram(program([legs])), 1))).toBe(false);
  });
});
