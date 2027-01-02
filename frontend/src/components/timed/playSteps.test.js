import { describe, expect, it } from 'vitest';
import { queryKeys } from '../../api/queryKeys';
import { queryClient } from '../../lib/queryClient';
import { reviewRows } from '../../utils/timedReview';
import { buildPlaySteps, routinesDoing } from './playSteps';
import { targetText } from './playText';

const ROUTINE = { id: 5, exercises: [{ id: 61, exerciseId: 21, exerciseName: 'Bench', stepMode: 'until_done' }] };

describe('buildPlaySteps', () => {
  // Nate, 2026-12-28: "Yes, show them as the target". Shown, and never where the review would save them from.
  it("shows the plan's reps to someone with none of their own, apart from any reps of theirs", () => {
    const lists = {
      7: [{ id: 5, exercises: [{ id: 61, targetWeight: 135, targetUnit: 'lb', targetReps: 10, ownTarget: true }] }],
      8: [{ id: 5, exercises: [{ id: 61, targetWeight: null, targetReps: 10, ownTarget: false, plan: { setCount: 3, sets: [{ reps: 10, repsMax: 12 }] } }] }],
      // A server from before plans sent the creator's first reps alone, which were nobody's target.
      9: [{ id: 5, exercises: [{ id: 61, targetWeight: null, targetReps: 10, ownTarget: false }] }],
    };
    const [step] = buildPlaySteps(ROUTINE, [7, 8, 9], (id) => lists[id]);
    expect(step.targets).toEqual({ 7: { weight: 135, unit: 'lb', reps: 10 }, 8: { weight: null, unit: null, reps: null, plan: { reps: 10, repsMax: 12 } } });
    expect(targetText(step.targets[8])).toBe('10–12 reps');
    const run = { steps: [step], people: [{ personId: 8 }], results: { 0: { 8: { done: true } } } };
    expect(reviewRows(run, 8, { exerciseOf: () => ({ id: 21, loadType: 'external' }), defaultUnit: 'lb' })[0].reps).toBeNull();
  });

  it('reads a target from before the household changed its units in the ones it uses now', () => {
    const lists = { 7: [{ id: 5, exercises: [{ id: 61, targetWeight: 95, targetUnit: 'lb', targetReps: 10, ownTarget: true }] }] };
    const aim = (unit) => buildPlaySteps(ROUTINE, [7], (id) => lists[id], () => null, unit)[0].targets[7];
    expect(targetText(aim('kg'))).toBe('43 kg × 10');
    expect(targetText(aim('lb'))).toBe('95 lb × 10');
  });

  it("started from a program, gives each person their own targets for that week, over the routine's", () => {
    const mine = { ...ROUTINE, exercises: [{ ...ROUTINE.exercises[0], targetWeight: 135, targetUnit: 'lb', targetReps: 10, ownTarget: true }] };
    const week = { stepId: 61, targetWeight: 95, targetUnit: 'lb', targetReps: 6, targetRepsMax: 8 };
    const plan = [{ stepId: 61, setCount: 2, sets: [{ reps: 5 }] }];
    for (const [person, numbers] of [[7, { targets: [week], plan }], [8, { targets: null, plan }]]) {
      queryClient.setQueryData(queryKeys.routines(person), [mine]);
      queryClient.setQueryData(queryKeys.programs(person), [{ id: 3, workouts: [{ id: 31, routineId: 5, ...numbers }] }]);
    }
    const [step] = buildPlaySteps(mine, [7, 8], routinesDoing(() => ({ programId: 3, lap: 1, week: 1, workoutId: 31 })));
    expect(step.targets).toEqual({ 7: { weight: 95, unit: 'lb', reps: 6, repsMax: 8 }, 8: { weight: 135, unit: 'lb', reps: 10 } });
    expect(buildPlaySteps(mine, [7], routinesDoing(() => undefined))[0].targets[7].weight).toBe(135);
    queryClient.clear();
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

  // V176: "95×12, 115×10, 135×8 lb".
  it('gives each round its own target, to each person their own', () => {
    const routine = {
      id: 5,
      rounds: 3,
      exercises: [
        { id: 60, exerciseId: 20, exerciseName: 'Jacks', section: 'warmup' },
        { id: 61, exerciseId: 21, exerciseName: 'Bench', stepMode: 'until_done', section: 'main' },
      ],
    };
    const set = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: targetWeight == null ? null : 'lb' });
    const step = (own) => [{ id: 5, exercises: [{ id: 60 }, { id: 61, section: 'main', ownTarget: true, ...own }] }];
    const lists = {
      7: step({ ...set(95, 12), targetSets: [set(95, 12), set(115, 10), set(135, 8)] }),
      // Two rounds planned, then a third added by whoever manages the routine: the last one carries on.
      8: step({ ...set(30, 10), targetSets: [set(30, 10), set(35, 8)] }),
      // A round left blank is a dash, never another round's number.
      9: step({ ...set(50, 5), targetSets: [set(50, 5), set(null, null), set(60, 3)] }),
      10: step(set(20, 20)),
    };
    const [jacks, ...rounds] = buildPlaySteps(routine, [7, 8, 9, 10], (id) => lists[id], () => null);
    expect(jacks.targets).toEqual({});
    const seen = (id) => rounds.map((r) => r.targets[id] && `${r.targets[id].weight}x${r.targets[id].reps}`);
    expect(seen(7)).toEqual(['95x12', '115x10', '135x8']);
    expect(seen(8)).toEqual(['30x10', '35x8', '35x8']);
    expect(seen(9)).toEqual(['50x5', undefined, '60x3']);
    expect(seen(10)).toEqual(['20x20', '20x20', '20x20']);
    expect(rounds[0]).not.toHaveProperty('byRound');
  });
});
