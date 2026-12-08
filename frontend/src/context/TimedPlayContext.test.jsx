import { act, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimedPlayProvider, useTimedPlay } from './TimedPlayContext';
import { useAuth } from './AuthContext';
import { useAppState } from './AppStateContext';
import { loadTimedRun, saveTimedRun } from '../lib/timedPlayPersistence';
import { cancelStepAlerts, scheduleStepAlerts } from '../lib/native';
import { playCue } from '../lib/cues';
import { dispatchDurableWrite } from '../lib/queryClient';
import { queryKeys } from '../api/queryKeys';
import { GET_READY_SECONDS, IDLE_END_MS, REVIEW } from '../utils/timedPlay';

// The timed routine player's one run on this device (phase 4): started for everyone in it, written
// synchronously on every change, moved on by the wall clock (never by counting ticks), told to the
// device while Huddle is in the background, and paused by a phone call.

vi.mock('./AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('./AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../lib/native', () => ({
  scheduleStepAlerts: vi.fn(),
  cancelStepAlerts: vi.fn(),
  ensureRestNotificationPermission: vi.fn(),
}));
let interrupted = null;
vi.mock('../lib/cues', () => ({
  primeCues: vi.fn(),
  playCue: vi.fn(),
  onInterrupted: (fn) => {
    interrupted = fn;
    return () => {
      interrupted = null;
    };
  },
}));
vi.mock('../lib/haptics', () => ({ tryHaptic: vi.fn() }));
vi.mock('../lib/queryClient', () => ({ dispatchDurableWrite: vi.fn(), START_WORKOUT_MUTATION_KEY: ['startWorkout'] }));

const ROUTINE = { id: 6, name: 'Intervals' };
const STEPS = [
  { stepId: 61, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, restAfterSeconds: 30, targets: {} },
  { stepId: 62, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null, targets: {} },
];

let appState;
let play;
let client;
let nav;
const where = { pathname: null };

function Probe() {
  play = useTimedPlay();
  nav = useNavigate();
  where.pathname = useLocation().pathname;
  return null;
}

function mount() {
  client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/routines']}>
        <TimedPlayProvider>
          <Routes>
            <Route path="*" element={<Probe />} />
          </Routes>
        </TimedPlayProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2026-12-07T18:00:00Z'));
  localStorage.clear();
  vi.clearAllMocks();
  appState = { startRoutine: vi.fn(), startRoutineTogether: vi.fn(), stampRoutineRunEnded: vi.fn() };
  useAppState.mockImplementation(() => appState);
  useAuth.mockReturnValue({ status: 'authenticated', account: { id: 42 }, user: { id: 3 } });
  setVisibility('visible');
});

afterEach(() => {
  vi.useRealTimers();
});

function startOne() {
  act(() =>
    play.start({ routine: ROUTINE, steps: STEPS, people: [{ personId: 7, freshWorkout: true }], activePersonId: 7 }),
  );
}

describe('TimedPlayProvider', () => {
  it('starts the routine for the person in its own run, keeps the run on the device and opens the player', () => {
    mount();
    startOne();

    expect(appState.startRoutine).toHaveBeenCalledTimes(1);
    const [routineId, options] = appState.startRoutine.mock.calls[0];
    expect(routineId).toBe(6);
    expect(options).toMatchObject({ routineName: 'Intervals', freshWorkout: true, personId: 7, startedAt: '2026-12-07T18:00:00.000Z' });
    expect(play.run.people[0].runKey).toBe(options.key);
    expect(play.isPlaying).toBe(true);
    expect(play.includes(7)).toBe(true);
    expect(play.includes(8)).toBe(false);
    expect(loadTimedRun(42, 3)).toEqual(play.run);
    expect(where.pathname).toBe('/app/play');
  });

  it('starts a family run for everyone, with one group key, and anyone switched to opens the player', () => {
    mount();
    act(() =>
      play.start({
        routine: ROUTINE,
        steps: STEPS,
        people: [
          { personId: 7, freshWorkout: true },
          { personId: 8, freshWorkout: false },
        ],
        activePersonId: 7,
      }),
    );

    const [, options] = appState.startRoutineTogether.mock.calls[0];
    expect(options.groupKey).toBeTruthy();
    expect(options.firstPath).toBe('/app/play');
    expect(options.people.map((p) => [p.personId, p.freshWorkout])).toEqual([
      [7, true],
      [8, false],
    ]);
    expect(play.run.key).toBe(options.groupKey);
    expect(play.run.people.map((p) => p.runKey)).toEqual(options.people.map((p) => p.key));
  });

  // Phase 5 (Nate, Dec 7): starting a timed routine starts the workout too, for everyone in it, as a
  // queued durable write each; the session bar lights at once from a placeholder, as on a first set.
  it('starts the workout for everyone in the run, queued, with the session bar lit at once', () => {
    mount();
    client.setQueryData(queryKeys.liveSession(8), { id: 55, startedAt: '2026-12-07T17:30:00.000Z' });
    act(() =>
      play.start({
        routine: ROUTINE,
        steps: STEPS,
        people: [
          { personId: 7, freshWorkout: true },
          { personId: 8, freshWorkout: false },
        ],
        activePersonId: 7,
      }),
    );

    const calls = dispatchDurableWrite.mock.calls.filter(([, key]) => key[0] === 'startWorkout');
    expect(calls.map(([, , vars]) => vars.personId)).toEqual([7, 8]);
    const groupKey = play.run.key;
    for (const [i, [c, , vars]] of calls.entries()) {
      expect(c).toBe(client);
      expect(vars).toMatchObject({
        startedAt: '2026-12-07T18:00:00.000Z',
        tempId: `start-${play.run.people[i].runKey}`,
        routineRun: { key: play.run.people[i].runKey, routineId: 6, routineName: 'Intervals', groupKey },
      });
    }
    expect(client.getQueryData(queryKeys.liveSession(7))).toEqual({ id: null, startedAt: '2026-12-07T18:00:00.000Z' });
    // An open workout is joined, never replaced by a placeholder.
    expect(client.getQueryData(queryKeys.liveSession(8)).id).toBe(55);
  });

  it('comes back after a reload where the wall clock says it is, not where it was left', () => {
    mount();
    startOne();
    const saved = loadTimedRun(42, 3);

    // The app is killed, and opened again 80 seconds later: the get-ready (10s) and the Row (60s) ran
    // out meanwhile, so it is 10 seconds into the rest.
    vi.setSystemTime(new Date(Date.parse('2026-12-07T18:00:00Z') + (GET_READY_SECONDS + 60 + 10) * 1000));
    saveTimedRun(42, 3, saved);
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TimedPlayProvider>
            <Probe />
          </TimedPlayProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    act(() => vi.advanceTimersByTime(300));

    expect(play.run.seg).toBe(2);
    expect(play.run.results[0][7]).toMatchObject({ seconds: 60, skipped: false, clockTimed: true });
    view.unmount();
  });

  it('tells the device each step change while in the background, and takes it back on return', () => {
    mount();
    startOne();

    act(() => setVisibility('hidden'));
    expect(scheduleStepAlerts).toHaveBeenCalledTimes(1);
    const alerts = scheduleStepAlerts.mock.calls[0][0];
    expect(alerts.map((a) => a.title)).toEqual(['Row', 'Rest 0:30', 'Plank']);

    act(() => setVisibility('visible'));
    expect(cancelStepAlerts).toHaveBeenCalled();
  });

  it('pauses for a phone call while on screen', () => {
    mount();
    startOne();

    act(() => interrupted());
    expect(play.run.pausedAt).not.toBeNull();
  });

  it('beeps the last three seconds of the get-ready, then the go', () => {
    mount();
    startOne();
    act(() => vi.advanceTimersByTime((GET_READY_SECONDS + 0.5) * 1000));

    expect(playCue.mock.calls.map(([cue]) => cue)).toEqual(['tick', 'tick', 'tick', 'go']);
  });

  it('stamps each person with when the run ended, once, as it goes to its review', () => {
    mount();
    startOne();
    act(() => vi.advanceTimersByTime(20_000));
    act(() => play.end());

    expect(play.run.status).toBe(REVIEW);
    expect(appState.stampRoutineRunEnded).toHaveBeenCalledTimes(1);
    expect(appState.stampRoutineRunEnded).toHaveBeenCalledWith(7, play.run.people[0].runKey, '2026-12-07T18:00:20.000Z');
  });

  it('ends a run left waiting for an hour at the moment it went idle', () => {
    mount();
    startOne();
    // The get-ready and the Row run out; then the Plank waits for a Done nobody taps.
    act(() => vi.advanceTimersByTime((GET_READY_SECONDS + 60 + 30) * 1000 + IDLE_END_MS + 1000));

    expect(play.run.status).toBe(REVIEW);
    expect(play.run.endedAt).toBe(Date.parse('2026-12-07T18:00:00Z') + (GET_READY_SECONDS + 60 + 30) * 1000);
  });

  it("keeps each login's run apart", () => {
    mount();
    startOne();
    expect(loadTimedRun(42, 4)).toBeNull();
  });

  // Nate, Dec 7: minimized is the device's. Leaving the player minimizes it for everyone in the run
  // (AppShell's person switch reads it), opening it un-minimizes it, and it survives a reload.
  it('minimizes the player for the whole device when it is left, and keeps that through a reload', () => {
    const { unmount } = mount();
    startOne();
    expect(play.minimized).toBe(false);

    act(() => nav('/app/log'));
    expect(play.minimized).toBe(true);
    expect(loadTimedRun(42, 3).minimized).toBe(true);

    unmount();
    mount();
    expect(play.minimized).toBe(true);
    act(() => nav('/app/play'));
    expect(play.minimized).toBe(false);
    expect(loadTimedRun(42, 3).minimized).toBe(false);
  });

  it('forgets the run on clear', () => {
    mount();
    startOne();
    act(() => play.clear());
    expect(play.run).toBeNull();
    expect(loadTimedRun(42, 3)).toBeNull();
  });
});
