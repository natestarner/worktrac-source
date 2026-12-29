import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { chooseStepExercise, listRoutines } from '../api/routines';
import { registerOfflineMutationDefaults } from './queryClient';
import { describeOutboxMutation } from './outboxDescribe';
import { fetchRoutines } from './routineList';
import { raiseTarget } from './raiseTarget';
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

// Picked, then somebody else's screen and Start, on a slow connection: a list asked for before the choice
// reached the server answered without it, and the routine started with the old exercise (lower, 2026-12-27).
it('stays on the list when an answer from before it reached the server lands', async () => {
  const queryKey = queryKeys.routines(7);
  const fetchList = () => client.fetchQuery({ queryKey, queryFn: () => fetchRoutines(client, 7) });
  let land;
  chooseStepExercise.mockImplementationOnce(() => new Promise((resolve) => { land = resolve; }));
  listRoutines.mockResolvedValue([routine]);
  await keep(KNEE);

  // While it is still on its way.
  await fetchList();
  expect(chosen()).toEqual([{ exerciseId: 2, exerciseName: 'Knee Push-up', trackingType: 'strength' }, null]);

  // And asked for before it landed, answering after.
  let answer;
  listRoutines.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  const late = fetchList().catch(() => {});
  await vi.waitFor(() => expect(answer).toBeDefined());
  const saved = { ...routine, exercises: [{ ...routine.exercises[0], chosen: { exerciseId: 2, exerciseName: 'Knee Push-up', trackingType: 'strength' } }, routine.exercises[1]] };
  listRoutines.mockResolvedValue([saved]);
  land(null);
  await vi.waitFor(() => expect(listRoutines).toHaveBeenCalledTimes(3));
  answer([routine]);
  await late;
  expect(chosen()[0]?.exerciseId).toBe(2);
});

it("puts a queued target on an answer too, and leaves other people's lists alone", async () => {
  onlineManager.setOnline(false);
  const to = { weight: 25, reps: 8, unit: 'lb' };
  await raiseTarget(client, { personId: 7, routineId: 5, stepId: 31, exercise: { exerciseId: 1, exerciseName: 'Push-up' }, from: { ...to, weight: 20 }, to });
  listRoutines.mockResolvedValue([routine]);
  expect((await fetchRoutines(client, 7))[0].exercises[0]).toMatchObject({ targetWeight: 25, targetReps: 8 });
  expect(await fetchRoutines(client, 8)).toEqual([routine]);
});
