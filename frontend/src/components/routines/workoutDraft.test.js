import { afterEach, describe, expect, it } from 'vitest';
import { clearExerciseIdMap, setExerciseIdMapping } from '../../lib/exerciseIdMap';
import { hasUnsavedExercise, isDraftDirty, routineRequest, setDraftTimed, setRowTarget, withSavedExercises } from './routineDraft';
import { draftFromWorkout, usedRoutine } from './workoutDraft';

const TEMP = 'temp-exercise-1';
const library = new Map(
  [
    { id: 1, name: 'Bench Press', primaryMuscles: ['chest'] },
    { id: 2, name: 'Overhead Press', primaryMuscles: ['shoulders'] },
    { id: 3, name: 'My Own Thing' },
    { id: TEMP, name: 'Made offline' },
  ].map((e) => [e.id, e]),
);
const exerciseOf = (id) => library.get(id);
const entry = (exerciseId, sets, extra) => ({ exerciseId, exerciseName: `Lift ${exerciseId}`, sets, ...extra });
const set = (extra) => ({ weight: 100, reps: 8, unit: 'lb', ...extra });
const steps = (draft) => draft.rows.map((r) => [r.exerciseId, r.targetSetCount]);

afterEach(() => clearExerciseIdMap());

describe('draftFromWorkout', () => {
  it('is a new routine with the exercises in order and how many sets of each, and no weights or reps', () => {
    const { draft, leftOut } = draftFromWorkout([entry(2, [set(), set({ reps: 6 })]), entry(1, [set(), set(), set()])], { exerciseOf });

    expect(draft.routineId).toBeNull();
    expect(steps(draft)).toEqual([[2, 2], [1, 3]]);
    expect(draft.rows.every((r) => r.targetWeight === null && r.targetReps === null && r.targetSets === null)).toBe(true);
    expect(leftOut).toEqual([]);
    // Leaving the builder keeps it, like anything else unsaved.
    expect(isDraftDirty(draft)).toBe(true);
  });

  it("doesn't count warm-ups, and keeps an exercise that had nothing else", () => {
    const warm = set({ warmup: true });
    const { draft } = draftFromWorkout([entry(1, [warm, set(), set()]), entry(2, [warm])], { exerciseOf });

    expect(steps(draft)).toEqual([[1, 2], [2, null]]);
  });

  it('names it after the kind of workout, and never twice the same', () => {
    const nameWith = (routines) => draftFromWorkout([entry(1, [set()]), entry(2, [set()])], { exerciseOf, routines }).draft.name;

    expect(nameWith([])).toBe('Upper push');
    expect(nameWith([{ name: 'upper push ' }, { name: 'Upper push 2' }])).toBe('Upper push 3');
  });

  it('leaves the name to the person when the exercises say nothing', () => {
    expect(draftFromWorkout([entry(3, [set()])], { exerciseOf }).draft.name).toBe('');
  });

  it('leaves out an exercise that is no longer in the library, and says which', () => {
    const { draft, leftOut } = draftFromWorkout([entry(1, [set()]), entry(99, [set()])], { exerciseOf });

    expect(steps(draft)).toEqual([[1, 1]]);
    expect(leftOut).toEqual(['Lift 99']);
  });
});

// Self-paced, Log fills in last time's numbers; the timed player has nothing else to show, so there the workout's
// weights are the person's targets, as its review would have kept them. Never the reps.
describe('its weights, when Timed goes on', () => {
  const targets = (draft) => draft.rows.map(({ targetWeight, targetReps, targetUnit }) => [targetWeight, targetReps, targetUnit]);
  const timedFrom = (...entries) => setDraftTimed(draftFromWorkout(entries, { exerciseOf }).draft, true, exerciseOf);

  it('are the targets, with no reps', () => {
    const draft = timedFrom(entry(1, [set(), set()]), entry(2, [set({ weight: 20, unit: 'kg' })]), entry(3, [set({ weight: 0 })]));

    expect(targets(draft)).toEqual([[100, null, 'lb'], [20, null, 'kg'], [null, null, null]]);
    expect(draft.rows.every((r) => r.targetSets === null)).toBe(true);
    expect(routineRequest(draft, 'lb', exerciseOf).exercises[0]).toMatchObject({ targetWeight: 100, targetReps: null, targetUnit: 'lb' });
  });

  it('are one for each round where the sets differed, warm-ups and another unit left out', () => {
    const [row] = timedFrom(entry(1, [set({ weight: 45, warmup: true }), set(), set({ weight: 50, unit: 'kg' }), set({ weight: 110 })])).rows;

    expect(row.targetSets.map((t) => [t.targetWeight, t.targetReps])).toEqual([[100, null], [110, null]]);
    expect(row.targetWeight).toBe(100);
  });

  it('go again when Timed goes off, and a target somebody typed stays', () => {
    const timed = timedFrom(entry(1, [set(), set({ weight: 110 })]), entry(2, [set()]));
    const typed = setRowTarget(timed, timed.rows[1].key, { targetWeight: 80 }, 'lb');
    const off = setDraftTimed(typed, false);

    expect(targets(off)).toEqual([[null, null, null], [80, null, 'lb']]);
    expect(off.rows[0].targetSets).toBeNull();
    expect(targets(setDraftTimed(off, true, exerciseOf))).toEqual([[100, null, 'lb'], [80, null, 'lb']]);
  });
});

describe('an exercise made offline', () => {
  it('waits for its own id, then takes it', () => {
    const { draft } = draftFromWorkout([entry(TEMP, [set()])], { exerciseOf });
    expect(hasUnsavedExercise(draft)).toBe(true);
    expect(withSavedExercises(draft)).toBe(draft);

    setExerciseIdMapping(TEMP, 40);
    expect(hasUnsavedExercise(draft)).toBe(false);
    expect(routineRequest(withSavedExercises(draft), 'lb', exerciseOf).exercises.map((e) => e.exerciseId)).toEqual([40]);
  });

  // Half its sets are in History under the real id, half still queued under the one made here.
  it('is one step however its sets name it', () => {
    setExerciseIdMapping(TEMP, 1);
    expect(steps(draftFromWorkout([entry(1, [set()]), entry(TEMP, [set()])], { exerciseOf }).draft)).toEqual([[1, 2]]);
  });
});

describe('usedRoutine', () => {
  it("goes by History's word, and by a queued set's own", () => {
    expect(usedRoutine([entry(1, [set()], { routineName: null })])).toBe(false);
    expect(usedRoutine([entry(1, [set()], { routineName: 'Push Day' })])).toBe(true);
    expect(usedRoutine([entry(1, [set({ routineRun: { key: 'k' } })])])).toBe(true);
  });
});
