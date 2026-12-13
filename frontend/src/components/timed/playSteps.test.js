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

  // Read as the review reads it (Duet, Dec 13: "0 lb" showed for a 0 x 0 bench target the review asked for).
  it('reads a 0 the way the review does: no reps, and no weight on an exercise that takes one', () => {
    const routine = {
      id: 5,
      exercises: [
        { id: 61, exerciseId: 21, exerciseName: 'Bench', stepMode: 'until_done' },
        { id: 62, exerciseId: 22, exerciseName: 'Pull-up', stepMode: 'until_done' },
      ],
    };
    const lists = {
      7: [
        {
          id: 5,
          exercises: [
            { id: 61, targetWeight: 0, targetUnit: 'lb', targetReps: 0, ownTarget: true },
            { id: 62, targetWeight: 0, targetUnit: 'lb', targetReps: 0, ownTarget: true },
          ],
        },
      ],
    };
    const catalog = { 21: { id: 21, loadType: 'external' }, 22: { id: 22, loadType: 'bodyweight' } };
    const [bench, pullUp] = buildPlaySteps(routine, [7], (id) => lists[id], (id) => catalog[id]);
    expect(bench.targets).toEqual({});
    expect(pullUp.targets).toEqual({ 7: { weight: 0, unit: 'lb', reps: null } });
  });

  // The player hand-off: the warm-up once, the workout once per round, the cool-down once.
  it('lays the routine out in play order, the workout repeated for each round', () => {
    const routine = {
      id: 9,
      rounds: 2,
      exercises: [
        { id: 1, exerciseId: 1, exerciseName: 'Squat', stepMode: 'until_done', section: 'main' },
        { id: 2, exerciseId: 2, exerciseName: 'Stretch', stepMode: 'countdown', durationSeconds: 30, section: 'cooldown' },
        { id: 3, exerciseId: 3, exerciseName: 'Jacks', stepMode: 'countdown', durationSeconds: 30, section: 'warmup' },
        { id: 4, exerciseId: 4, exerciseName: 'Row', stepMode: 'until_done', section: 'main' },
      ],
    };
    const steps = buildPlaySteps(routine, [7], () => []);
    expect(steps.map((st) => `${st.exerciseName}:${st.round ?? '-'}`)).toEqual([
      'Jacks:-',
      'Squat:1',
      'Row:1',
      'Squat:2',
      'Row:2',
      'Stretch:-',
    ]);
    expect(steps[3].baseIndex).toBe(0);
  });
});
