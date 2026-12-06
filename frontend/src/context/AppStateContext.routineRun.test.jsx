import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppStateProvider, useAppState } from './AppStateContext';
import { useAuth } from './AuthContext';
import { loadAppState } from '../lib/appStatePersistence';
import { enqueueOutboxWrite } from '../lib/queryClient';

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
}));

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
