import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppStateProvider, useAppState } from './AppStateContext';
import { useAuth } from './AuthContext';
import { loadAppState } from '../lib/appStatePersistence';
import { enqueueOutboxWrite } from '../lib/queryClient';
import { finishProgramWorkout } from '../lib/programEntries';

// Routine runs (phase 1d): the device names a run when a routine starts, and ONE watcher in the
// provider queues its end whenever the run goes away, by whatever path ended the routine.

vi.mock('./AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../lib/appStatePersistence', () => ({
  loadAppState: vi.fn(),
  saveAppState: vi.fn(() => true),
}));
vi.mock('../lib/queryClient', () => ({
  END_ROUTINE_RUN_MUTATION_KEY: ['endRoutineRun'],
  enqueueOutboxWrite: vi.fn(),
  queryClient: {},
}));
vi.mock('../lib/programEntries', () => ({ finishProgramWorkout: vi.fn() }));

let api;
function Harness() {
  api = useAppState();
  return <span data-testid="hydrated">{String(api.hydrated)}</span>;
}

const AUTHED = { status: 'authenticated', account: { id: 42 }, user: { id: 1 }, people: [{ id: 7 }], freshLogin: false };

async function mount(byPerson = { 7: {} }) {
  loadAppState.mockResolvedValue({ activePersonId: 7, byPerson });
  const view = render(
    <AppStateProvider>
      <Harness />
    </AppStateProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('hydrated').textContent).toBe('true'));
  return view;
}

function endsQueued() {
  return enqueueOutboxWrite.mock.calls.filter(([key]) => key[0] === 'endRoutineRun').map(([, vars]) => vars);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue(AUTHED);
});

// Nate, 2027-01-02: a number typed and never logged came back in the next workout.
describe('a number typed for a workout that is over', () => {
  const typed = { exerciseId: 3, weight: 300, reps: 5, setCount: 1, source: 'user' };
  it('is forgotten for that person, and only for them', async () => {
    await mount({ 7: {}, 8: { draftExerciseId: 3, draftSource: 'user', weightDraft: 90 } });
    act(() => api.setDraft(typed));
    act(() => api.forgetDraft(8));
    expect(api.draftExerciseId).toBe(3);
    act(() => api.forgetDraft(7));
    expect(api.draftExerciseId).toBeNull();
    expect(api.draftSource).toBe('prefill');
  });

  it('leaves the numbers of a set just logged, which stand until that set is in the list', async () => {
    await mount();
    act(() => api.setDraft({ ...typed, source: 'logged' }));
    act(() => api.forgetDraft(7));
    expect(api.draftExerciseId).toBe(3);
  });
});

describe('routine runs in app state', () => {
  it('names the run on the device when a routine starts', async () => {
    await mount();

    act(() => api.startRoutine(4, { routineName: 'Push Day' }));

    expect(api.routineRun).toEqual({
      key: expect.any(String),
      routineId: 4,
      routineName: 'Push Day',
      startedAt: expect.any(String),
      freshWorkout: false,
    });
    expect(api.routineRun.key.length).toBeGreaterThan(8);
    expect(endsQueued()).toEqual([]);
  });

  // Whether a workout was already under way decides whether ending both shows the workout's card
  // after the routine's end sheet (EndWorkoutSheet). Unsaid reads as false: the card shows.
  it('remembers whether the routine started the workout', async () => {
    await mount();

    act(() => api.startRoutine(4, { routineName: 'Push Day', freshWorkout: true }));

    expect(api.routineRun.freshWorkout).toBe(true);
  });

  it('queues the end once when the routine ends', async () => {
    await mount();
    act(() => api.startRoutine(4, { routineName: 'Push Day' }));
    const { key } = api.routineRun;

    act(() => api.endRoutine());
    act(() => api.setLastTab('/app/history')); // any later change must not end it again

    expect(api.routineRun).toBeNull();
    expect(endsQueued()).toEqual([{ personId: 7, key, routineName: 'Push Day', endedAt: expect.any(String) }]);
  });

  it('counts a run started from a program there when it ends, however it ended, only with something done', async () => {
    const program = { programId: 3, lap: 1, week: 1, workoutId: 11 };
    const run = { key: 'k-1', routineId: 4, routineName: 'Push Day', startedAt: '2026-12-04T10:00:00Z', program };
    await mount({ 7: { activeRoutineId: 4, routineRun: run, routineLoggedSteps: [0] } });
    act(() => api.startRoutine(5, { program }));
    expect(finishProgramWorkout.mock.calls.map(([, id, ended]) => [id, ended.key])).toEqual([['7', 'k-1']]);
    act(() => api.endRoutine());
    expect(finishProgramWorkout).toHaveBeenCalledTimes(1);
  });

  it('ends the run when the routine is finished from Next', async () => {
    await mount();
    act(() => api.startRoutine(4));
    const { key } = api.routineRun;

    act(() => api.nextExerciseInRoutine(null));

    expect(endsQueued().map((v) => v.key)).toEqual([key]);
  });

  it('ends the previous run when another routine starts', async () => {
    await mount();
    act(() => api.startRoutine(4));
    const first = api.routineRun.key;

    act(() => api.startRoutine(5));

    expect(api.routineRun.key).not.toBe(first);
    expect(endsQueued().map((v) => v.key)).toEqual([first]);
  });

  it('does not treat hydrating a running routine as ending it', async () => {
    const run = { key: 'k-1', routineId: 4, routineName: 'Push Day', startedAt: '2026-12-04T10:00:00Z' };
    await mount({ 7: { activeRoutineId: 4, routineRun: run } });

    expect(api.routineRun).toEqual(run);
    expect(endsQueued()).toEqual([]);
  });

  it('does not end a run when the person is removed from the household', async () => {
    const run = { key: 'k-1', routineId: 4, routineName: null, startedAt: '2026-12-04T10:00:00Z' };
    const view = await mount({ 7: {}, 8: { activeRoutineId: 4, routineRun: run } });
    useAuth.mockReturnValue({ ...AUTHED, people: [{ id: 7 }, { id: 8 }] });
    view.rerender(
      <AppStateProvider>
        <Harness />
      </AppStateProvider>,
    );

    useAuth.mockReturnValue({ ...AUTHED, people: [{ id: 7 }] });
    view.rerender(
      <AppStateProvider>
        <Harness />
      </AppStateProvider>,
    );

    expect(endsQueued()).toEqual([]);
  });

  // A routine running when the app updated to a build with runs: it gets one, so its remaining sets
  // are counted, and ending it later ends that run.
  it('gives a routine started before runs a run of its own', async () => {
    await mount({ 7: { activeRoutineId: 4, routineIndex: 1 } });

    await waitFor(() => expect(api.routineRun).not.toBeNull());
    expect(api.routineRun).toMatchObject({ routineId: 4, routineName: null });
    const { key } = api.routineRun;

    act(() => api.endRoutine());
    expect(endsQueued().map((v) => v.key)).toEqual([key]);
  });
});

// Phase 2b: "Who's doing this?" starts a family routine for everyone ticked. Each person gets their
// OWN run (their own key, card, position and pills), all tied by one group key, all named on the
// device like any other start.
describe('starting a family routine together', () => {
  const TWO = { ...AUTHED, people: [{ id: 7 }, { id: 8 }, { id: 9 }] };

  it('gives each person their own run, tied by one group key', async () => {
    useAuth.mockReturnValue(TWO);
    await mount({ 7: {}, 8: {}, 9: {} });

    act(() =>
      api.startRoutineTogether(4, {
        routineName: 'Family Night',
        people: [
          { personId: 7, freshWorkout: true },
          { personId: 8, freshWorkout: false },
        ],
        firstPath: '/app/log/exercise/11',
        activePersonId: 7,
      }),
    );

    const mine = api.routineRun;
    expect(api.activePersonId).toBe(7);
    expect(mine).toMatchObject({ routineId: 4, routineName: 'Family Night', freshWorkout: true });
    expect(mine.groupKey).toEqual(expect.any(String));
    expect(api.activeRoutineId).toBe(4);
    expect(api.routineIndex).toBe(0);

    act(() => api.selectPerson(8));
    expect(api.routineRun).toMatchObject({ routineId: 4, freshWorkout: false, groupKey: mine.groupKey });
    expect(api.routineRun.key).not.toBe(mine.key);
    expect(api.routineRun.startedAt).toBe(mine.startedAt);
    // Nobody else holds the device: their own screen opens on the first step when it's their turn.
    expect(api.lastTab).toBe('/app/log/exercise/11');
    expect(api.lastLogPath).toBe('/app/log/exercise/11');

    act(() => api.selectPerson(9));
    expect(api.routineRun).toBeNull();
    const theirs = { routineId: 4, routineName: 'Family Night', startedAt: mine.startedAt, logged: false };
    expect(api.activeRoutinesByPerson).toEqual({ 7: theirs, 8: theirs });
    expect(endsQueued()).toEqual([]);
  });

  it('moves the device to the first person ticked when the starter is not doing it', async () => {
    useAuth.mockReturnValue(TWO);
    await mount({ 7: {}, 8: {}, 9: {} });

    act(() =>
      api.startRoutineTogether(4, {
        routineName: 'Family Night',
        people: [{ personId: 8 }, { personId: 9 }],
        firstPath: '/app/log/exercise/11',
        activePersonId: 8,
      }),
    );

    expect(api.activePersonId).toBe(8);
    expect(api.routineRun).toMatchObject({ routineId: 4, freshWorkout: false });
    act(() => api.selectPerson(7));
    expect(api.routineRun).toBeNull();
    expect(api.activeRoutineId).toBeNull();
  });

  it("ends whatever routine a person was in when the group start replaces it, and only theirs", async () => {
    useAuth.mockReturnValue(TWO);
    const run8 = { key: 'k-8', routineId: 2, routineName: 'Legs', startedAt: '2026-12-06T10:00:00Z' };
    const run9 = { key: 'k-9', routineId: 3, routineName: 'Arms', startedAt: '2026-12-06T10:00:00Z' };
    await mount({ 7: {}, 8: { activeRoutineId: 2, routineRun: run8 }, 9: { activeRoutineId: 3, routineRun: run9 } });

    act(() =>
      api.startRoutineTogether(4, {
        routineName: 'Family Night',
        people: [{ personId: 7 }, { personId: 8 }],
        activePersonId: 7,
      }),
    );

    expect(endsQueued()).toEqual([{ personId: 8, key: 'k-8', routineName: 'Legs', endedAt: expect.any(String) }]);
    expect(api.activeRoutinesByPerson[9]).toEqual({ routineId: 3, routineName: 'Arms', startedAt: run9.startedAt, logged: false });
  });

  // A run from before 2b has no group key: it hydrates and ends exactly as before.
  it('keeps a run persisted before group keys working', async () => {
    const run = { key: 'k-1', routineId: 4, routineName: 'Push Day', startedAt: '2026-12-04T10:00:00Z' };
    await mount({ 7: { activeRoutineId: 4, routineRun: run } });

    expect(api.routineRun).toEqual(run);
    act(() => api.endRoutine());
    expect(endsQueued().map((v) => v.key)).toEqual(['k-1']);
  });
  // Phase 6: the person went on following a family routine on their own phone, which owns their run
  // now. This device drops it WITHOUT ending it; their phone ends it when they save their review.
  it('hands a run off to the person\'s own phone without queuing its end', async () => {
    await mount();
    act(() => api.startRoutine(4, { routineName: 'Circuit' }));
    const { key } = api.routineRun;

    act(() => api.handOffRoutineRun(7, key));
    act(() => api.setLastTab('/app/history'));

    expect(api.routineRun).toBeNull();
    expect(endsQueued()).toEqual([]);
  });

  it('hands off only the run it names', async () => {
    await mount();
    act(() => api.startRoutine(4));
    act(() => api.handOffRoutineRun(7, 'some-other-run'));
    expect(api.routineRun).not.toBeNull();
  });
});
