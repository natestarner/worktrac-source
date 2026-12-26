import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { chooseStepExercise } from '../api/routines';
import { registerOfflineMutationDefaults } from './queryClient';
import { describeOutboxMutation } from './outboxDescribe';
import { keepStepChoice } from './stepChoice';

vi.mock('../api/routines', async (original) => ({ ...(await original()), chooseStepExercise: vi.fn().mockResolvedValue(null), listRoutines: vi.fn().mockResolvedValue([]) }));

const KNEE = { exerciseId: 2, exerciseName: 'Knee Push-up', trackingType: 'strength', note: 'Easier' };
const routine = { id: 5, exercises: [{ id: 31, exerciseId: 1, exerciseName: 'Push-up', chosen: null }, { id: 32, exerciseId: 9, chosen: null }] };
let client;
const chosen = () => client.getQueryData(queryKeys.routines(7))[0].exercises.map((step) => step.chosen);
const keep = (exercise) => keepStepChoice(client, { personId: 7, routineId: 5, stepId: 31, exercise });

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  registerOfflineMutationDefaults(client, { retry: false });
  client.setQueryData(queryKeys.routines(7), [routine]);
});
afterEach(() => onlineManager.setOnline(true));

it('shows at once with no signal, and is sent when it is back', async () => {
  onlineManager.setOnline(false);
  const kept = keep(KNEE);
  // Queued in the tap itself: Save leaves the page straight after.
  expect(client.getMutationCache().getAll()).toHaveLength(1);
  await kept;
  expect(chosen()).toEqual([{ exerciseId: 2, exerciseName: 'Knee Push-up', trackingType: 'strength' }, null]);
  expect(chooseStepExercise).not.toHaveBeenCalled();
  const [queued] = client.getMutationCache().getAll();
  expect(describeOutboxMutation({ mutationKey: queued.options.mutationKey, variables: queued.state.variables }, { peopleById: {}, exercisesById: {} }).exerciseName).toBe('Knee Push-up');

  onlineManager.setOnline(true);
  client.resumePausedMutations();
  await vi.waitFor(() => expect(chooseStepExercise).toHaveBeenCalledWith(7, 5, 31, 2));
});

it("goes back to the routine's own by choosing it", async () => {
  await keep(KNEE);
  await keep({ exerciseId: 1, exerciseName: 'Push-up' });
  expect(chosen()).toEqual([null, null]);
  await vi.waitFor(() => expect(chooseStepExercise).toHaveBeenLastCalledWith(7, 5, 31, 1));
});
