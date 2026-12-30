import { afterEach, describe, expect, it } from 'vitest';
import { clearExerciseIdMap, setExerciseIdMapping } from '../lib/exerciseIdMap';
import { alternativesLine, doingAt, routineAsDone, shownStep, stepAsDone, stepOptions, swapFrom } from './stepAlternatives';

const PUSH_UP = { exerciseId: 1, exerciseName: 'Push-up', trackingType: 'strength' };
const KNEE = { exerciseId: 2, exerciseName: 'Knee Push-up', trackingType: 'strength' };
const PLANK = { exerciseId: 3, exerciseName: 'Plank', trackingType: 'duration' };

const step = (over) => ({
  id: 31, ...PUSH_UP, targetWeight: 20, targetUnit: 'lb', targetReps: 12, targetSets: null, targetSetCount: 3,
  alternatives: [{ ...KNEE, note: 'Easier' }], chosen: null, alternativeTargets: [], ...over,
});

describe('a step as its person does it', () => {
  it('is the very same step when they do it as written', () => {
    const written = step();
    expect(stepAsDone(written)).toBe(written);
    const routine = { id: 1, exercises: [written] };
    expect(routineAsDone(routine)).toBe(routine);
  });

  it('carries sets and reps to another exercise, never the weight', () => {
    expect(stepAsDone(step({ chosen: KNEE }))).toMatchObject({
      id: 31, exerciseId: 2, exerciseName: 'Knee Push-up', targetWeight: null, targetReps: 12, targetSetCount: 3,
      insteadOf: { exerciseId: 1, exerciseName: 'Push-up' },
    });
  });

  it('carries only the sets between reps and a hold', () => {
    expect(stepAsDone(step({ chosen: PLANK }))).toMatchObject({ targetReps: null, targetSetCount: 3 });
  });

  it('takes their own target for that exercise when they have one', () => {
    const own = step({ chosen: KNEE, alternativeTargets: [{ exerciseId: 2, targetWeight: null, targetReps: 20, targetSetCount: 2 }] });
    expect(stepAsDone(own)).toMatchObject({ targetReps: 20, targetSetCount: 2 });
  });

  // "Hands on the floor" under an incline push-up tells somebody the wrong thing.
  it('has the tip written for that exercise, and keeps the step’s where there is none', () => {
    const tipped = (over) => step({ note: '3 sets of 8. Hands on the floor', ...over });
    expect(stepAsDone(tipped({ chosen: KNEE })).note).toBe('Easier');
    expect(stepAsDone(tipped({ chosen: PLANK })).note).toBe('3 sets of 8. Hands on the floor');
    expect(stepAsDone(tipped({ chosen: KNEE, alternatives: [{ ...KNEE, note: null }] })).note).toBe('3 sets of 8. Hands on the floor');
    expect(stepAsDone(stepAsDone(tipped({ chosen: KNEE })), PUSH_UP).note).toBe('3 sets of 8. Hands on the floor');
  });

  it("puts today's swap over what they do every time, and back again", () => {
    const once = routineAsDone({ id: 1, exercises: [step({ chosen: KNEE })] });
    expect(once.exercises[0].exerciseId).toBe(2);
    // On top of an answer already given, as the Log page does.
    expect(routineAsDone(once, { 0: PLANK }).exercises[0]).toMatchObject({ exerciseId: 3, insteadOf: { exerciseName: 'Push-up' } });
    expect(routineAsDone(once, { 0: PUSH_UP }).exercises[0]).toMatchObject({ exerciseId: 1, targetWeight: 20 });
  });

  describe('swapped to an exercise made with no signal', () => {
    afterEach(clearExerciseIdMap);
    it('takes its real id once it has one', () => {
      setExerciseIdMapping('temp-exercise-a', 77);
      const today = { 0: { exerciseId: 'temp-exercise-a', exerciseName: 'Ring Push-up', trackingType: null } };
      expect(routineAsDone({ id: 1, exercises: [step()] }, today).exercises[0].exerciseId).toBe(77);
    });
  });
});

it("offers the routine's own first, then its alternatives, then theirs when it is neither", () => {
  expect(stepOptions(step({ chosen: KNEE })).map((o) => o.exerciseId)).toEqual([1, 2]);
  expect(stepOptions(step({ chosen: PLANK }), KNEE).map((o) => o.exerciseId)).toEqual([1, 2, 3]);
  expect(alternativesLine(step())).toBe('or Knee Push-up');
  expect(alternativesLine(step({ alternatives: [] }))).toBeNull();
});

describe('in the timed player', () => {
  const round = (n, over) => ({ stepId: 31, baseIndex: 0, round: n, ...PUSH_UP, targets: { 7: { weight: 20, unit: 'lb', reps: 12 } }, ...over });
  const run = (over) => ({ steps: [round(1), round(2), round(3)], results: {}, ...over });

  it('shows the exercise most of them do, and the routine’s own on a tie', () => {
    const chosen = { 8: KNEE };
    const tied = run({ steps: [round(1, { chosen })] });
    expect(shownStep(tied, 0, [7, 8])).toMatchObject({ exerciseId: 1, insteadOf: null, doing: { 8: { exerciseId: 2 } } });
    expect(shownStep(tied, 0, [8])).toMatchObject({ exerciseId: 2, insteadOf: 'Push-up' });
    const most = run({ steps: [round(1, { chosen: { 8: KNEE, 9: KNEE } })] });
    expect(shownStep(most, 0, [7, 8, 9])).toMatchObject({ exerciseId: 2 });
    const asWritten = run();
    expect(shownStep(asWritten, 1, [7, 8])).toBe(asWritten.steps[1]);
  });

  it('shows the tip of the exercise it shows', () => {
    const tipped = run({ steps: [round(1, { note: 'Hands on the floor', alternatives: [{ ...KNEE, note: 'Easier' }], chosen: { 8: KNEE } })] });
    expect(shownStep(tipped, 0, [8]).note).toBe('Easier');
    expect(shownStep(tipped, 0, [7, 8]).note).toBe('Hands on the floor');
  });

  it('swaps from this round on, and leaves the rounds already done and saved', () => {
    const swapped = swapFrom(run({ results: { 2: { 7: { set: { reps: 12 } } } } }), 7, 1, KNEE);
    expect([0, 1, 2].map((i) => doingAt(swapped, i, 7).exerciseId)).toEqual([1, 2, 1]);
    expect(doingAt(swapped, 1, 7)).toMatchObject({ insteadOf: 'Push-up', target: { weight: null, reps: 12 } });
    expect(doingAt(swapped, 1, 8).exerciseId).toBe(1);
  });
});
