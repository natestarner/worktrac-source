import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { listRoutines, raiseStepTarget } from '../api/routines';
import { registerOfflineMutationDefaults } from './queryClient';
import { describeOutboxMutation } from './outboxDescribe';
import { raiseTarget } from './raiseTarget';

vi.mock('../api/routines', async (original) => ({ ...(await original()), raiseStepTarget: vi.fn().mockResolvedValue(null), listRoutines: vi.fn().mockResolvedValue([]) }));

const FROM = { weight: 160, reps: 10, unit: 'lb' };
const TO = { weight: 162.5, reps: 10, unit: 'lb' };
const step = { id: 31, exerciseId: 1, exerciseName: 'Barbell Row', targetWeight: 160, targetReps: 10, targetUnit: 'lb', targetSetCount: 3,
  alternativeTargets: [{ exerciseId: 2, targetWeight: 50, targetReps: 10, targetUnit: 'lb', targetSetCount: 3 }] };
let client;
const steps = () => client.getQueryData(queryKeys.routines(7))[0].exercises;
const raise = (exercise, from, to) => raiseTarget(client, { personId: 7, routineId: 5, stepId: 31, exercise, from, to });
const ROW = { exerciseId: 1, exerciseName: 'Barbell Row' };

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  registerOfflineMutationDefaults(client, { retry: false });
  client.setQueryData(queryKeys.routines(7), [{ id: 5, exercises: [step, { ...step, id: 32 }] }]);
});
afterEach(() => onlineManager.setOnline(true));

it('shows at once with no signal, keeps the sets, and is sent when it is back', async () => {
  onlineManager.setOnline(false);
  const raised = raise(ROW, FROM, TO);
  expect(client.getMutationCache().getAll()).toHaveLength(1);
  await raised;
  expect(steps()[0]).toMatchObject({ targetWeight: 162.5, targetReps: 10, targetUnit: 'lb', targetSetCount: 3 });
  expect(steps()[1]).toMatchObject({ targetWeight: 160 });
  expect(raiseStepTarget).not.toHaveBeenCalled();
  const [queued] = client.getMutationCache().getAll();
  expect(describeOutboxMutation({ mutationKey: queued.options.mutationKey, variables: queued.state.variables }, { peopleById: {}, exercisesById: {} }))
    .toMatchObject({ exerciseName: 'Barbell Row', detail: 'changed the target to 162.5 lb × 10' });

  onlineManager.setOnline(true);
  client.resumePausedMutations();
  await vi.waitFor(() => expect(raiseStepTarget).toHaveBeenCalledWith(7, 5, 31, { exerciseId: 1, from: FROM, to: TO }));
});

it('moves the target for the exercise they do there instead', async () => {
  await raise({ exerciseId: 2, exerciseName: 'Dumbbell Row' }, { ...FROM, weight: 50 }, { ...TO, weight: 52.5 });
  expect(steps()[0].targetWeight).toBe(160);
  expect(steps()[0].alternativeTargets[0]).toMatchObject({ exerciseId: 2, targetWeight: 52.5, targetSetCount: 3 });
});

it('asks for the list again once, after an Undo waiting behind it has landed too', async () => {
  onlineManager.setOnline(false);
  await raise(ROW, FROM, TO);
  await raise(ROW, TO, FROM);
  expect(steps()[0].targetWeight).toBe(160);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  onlineManager.setOnline(true);
  await client.resumePausedMutations();
  await vi.waitFor(() => expect(raiseStepTarget).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
  expect(listRoutines).not.toHaveBeenCalled(); // nobody is looking at the list here
});

it('is done when the routine has gone', async () => {
  raiseStepTarget.mockRejectedValueOnce(Object.assign(new Error('gone'), { status: 404 }));
  await raise(ROW, FROM, TO);
  await vi.waitFor(() => expect(client.getMutationCache().getAll()[0].state.status).toBe('success'));
});
