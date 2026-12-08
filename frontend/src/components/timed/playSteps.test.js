import { describe, expect, it } from 'vitest';
import { buildPlaySteps } from './playSteps';

const ROUTINE = { id: 5, exercises: [{ id: 61, exerciseId: 21, exerciseName: 'Bench', stepMode: 'until_done' }] };

describe('buildPlaySteps', () => {
  it("gives each person only their OWN target, never the creator's reps a family routine hands them", () => {
    const lists = {
      7: [{ id: 5, exercises: [{ id: 61, targetWeight: 135, targetUnit: 'lb', targetReps: 10, ownTarget: true }] }],
      // Max has set nothing: the server sends Nate's reps as a hint (ownTarget false).
      8: [{ id: 5, exercises: [{ id: 61, targetWeight: null, targetReps: 10, ownTarget: false }] }],
    };
    const [step] = buildPlaySteps(ROUTINE, [7, 8], (id) => lists[id]);
    expect(step.targets).toEqual({ 7: { weight: 135, unit: 'lb', reps: 10 } });
  });
});
