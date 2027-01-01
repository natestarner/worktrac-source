import { act, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimedPlayProvider, useTimedPlay } from './TimedPlayContext';
import { useAuth } from './AuthContext';
import { useAppState } from './AppStateContext';
import { loadTimedRun, saveTimedRun } from '../lib/timedPlayPersistence';
import { cancelStepAlerts, isSpeaking, prepareSpeech, scheduleStepAlerts, speak, stopSpeaking } from '../lib/native';
import { resetSpokenStepsForTests, setSpeaksSteps } from '../lib/spokenSteps';
import { playCue, resetCuesForTests } from '../lib/cues';
import { dispatchDurableWrite } from '../lib/queryClient';
import { queryKeys } from '../api/queryKeys';
import { GET_READY_SECONDS, IDLE_END_MS, REVIEW } from '../utils/timedPlay';

// The timed routine player's one run on this device (phase 4): started for everyone in it, written
// synchronously on every change, moved on by the wall clock (never by counting ticks), told to the
// device while Huddle is in the background, and paused by a phone call.

vi.mock('./AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('./AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../lib/native', () => ({
  isSpeaking: vi.fn(() => false),
  prepareSpeech: vi.fn(),
  primeSpeech: vi.fn(),
  speak: vi.fn(),
  stopSpeaking: vi.fn(),
  scheduleStepAlerts: vi.fn(),
  cancelStepAlerts: vi.fn(),
  ensureRestNotificationPermission: vi.fn(),
  syncPushRegistration: vi.fn(),
}));
// The real interruption rule, over a stand-in for the browser's sound: only the beeps are mocked.
let sound = null;
class FakeSound {
  state = 'running';
  resume = async () => {};
  constructor() {
    sound = this;
  }
  become(state) {
    this.state = state;
    this.onstatechange?.();
  }
}
vi.mock('../lib/cues', async (original) => ({ ...(await original()), playCue: vi.fn() }));
vi.mock('../lib/haptics', () => ({ tryHaptic: vi.fn() }));
const held = vi.hoisted(() => ({ routines: undefined }));
vi.mock('../lib/queryClient', () => ({ queryClient: { getQueryData: ([key]) => held[key] }, dispatchDurableWrite: vi.fn(), PROGRAM_ENTRY_MUTATION_KEY: ['program-entry'], START_WORKOUT_MUTATION_KEY: ['startWorkout'] }));
// The transport (phase 6): each test drives the exchange by hand through what was handed to it.
const sync = { publish: null, watch: null, closed: [] };
vi.mock('../lib/groupRunSync', () => ({
  publishRun: (key, nextBody, onView) => {
    sync.publish = { key, nextBody, onView, stopped: false, sentNow: 0 };
    const mine = sync.publish;
    const stop = () => {
      mine.stopped = true;
    };
    stop.now = () => {
      mine.sentNow += 1;
    };
    return stop;
  },
  closeRun: (key, body) => {
    const mine = { key, body, stopped: false };
    sync.closed.push(mine);
    return () => {
      mine.stopped = true;
    };
  },
  watchRun: (key, nextBody, onView) => {
    sync.watch = { key, nextBody, onView, stopped: false };
    const mine = sync.watch;
    return () => {
      mine.stopped = true;
    };
  },
}));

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

function mount(entries = ['/app/routines']) {
  client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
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
  resetSpokenStepsForTests();
  vi.clearAllMocks();
  resetCuesForTests();
  vi.stubGlobal('AudioContext', FakeSound);
  appState = { startRoutine: vi.fn(), startRoutineTogether: vi.fn(), stampRoutineRunEnded: vi.fn(), handOffRoutineRun: vi.fn() };
  sync.publish = null;
  sync.watch = null;
  sync.closed = [];
  useAppState.mockImplementation(() => appState);
  useAuth.mockReturnValue({ status: 'authenticated', account: { id: 42 }, user: { id: 3 } });
  setVisibility('visible');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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

  it('starts a workout, from now, for somebody brought in later, and not again for one who comes back', () => {
    mount();
    act(() => play.start({ routine: ROUTINE, steps: STEPS, people: [{ personId: 7, freshWorkout: true }], activePersonId: 7 }));
    dispatchDurableWrite.mockClear();
    vi.setSystemTime(new Date('2026-12-07T18:05:00Z'));
    const lily = { personId: 9, runKey: 'lily-run', groupKey: null, freshWorkout: true, startedAt: '2026-12-07T18:05:00.000Z' };
    act(() => play.addPerson(lily, null, { routineId: 6, routineName: 'Intervals' }));
    expect(dispatchDurableWrite.mock.calls.map(([, key, vars]) => [key[0], vars.personId, vars.startedAt, vars.routineRun.key])).toEqual([
      ['startWorkout', 9, '2026-12-07T18:05:00.000Z', 'lily-run'],
    ]);
    expect(client.getQueryData(queryKeys.liveSession(9))).toEqual({ id: null, startedAt: '2026-12-07T18:05:00.000Z' });
    act(() => play.removePerson(9));
    act(() => play.addPerson(lily));
    expect(dispatchDurableWrite).toHaveBeenCalledTimes(1);
  });

  // Max had ended his own workout on his phone; this one still showed it, and Discard left the new one open for him.
  it.each([
    ['one the server opened for the routine', '2026-12-07T18:00:00.000Z', true],
    ['one that was under way', '2026-12-07T17:30:00.000Z', false],
  ])('knows %s, whatever this phone thought', async (_, startedAt, fresh) => {
    dispatchDurableWrite.mockResolvedValueOnce({ id: 77, startedAt, endedAt: null });
    mount();
    await act(async () => play.start({ routine: ROUTINE, steps: STEPS, people: [{ personId: 8, freshWorkout: false }], activePersonId: 8 }));
    expect(play.run.people[0]).toMatchObject({ sessionId: 77, freshWorkout: fresh });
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

  it('says nothing aloud until that is turned on', () => {
    mount();
    startOne();
    act(() => vi.advanceTimersByTime((GET_READY_SECONDS + 62) * 1000));
    expect(speak).not.toHaveBeenCalled();
    expect(prepareSpeech).not.toHaveBeenCalled();
    act(() => setVisibility('hidden'));
    expect(scheduleStepAlerts.mock.calls[0][0].some((a) => 'say' in a)).toBe(false);
  });

  it('turned on, says what is next, hushes on pause, and leaves a hidden phone to the alerts', () => {
    setSpeaksSteps(true);
    mount();
    startOne();
    act(() => vi.advanceTimersByTime(300));
    expect(prepareSpeech.mock.calls[0][0]).toContain('Rest. Next: Plank');
    act(() => vi.advanceTimersByTime((GET_READY_SECONDS + 62) * 1000));
    expect(speak.mock.calls.map(([words]) => words)).toEqual(['Get ready. Next: Row', 'Rest. Next: Plank']);

    stopSpeaking.mockClear();
    act(() => play.pause());
    expect(stopSpeaking).toHaveBeenCalled();
    act(() => play.resume());

    act(() => setVisibility('hidden'));
    expect(scheduleStepAlerts).toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(60_000));
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('lets the switch be heard when it is turned on while paused', () => {
    mount();
    startOne();
    act(() => play.pause());
    stopSpeaking.mockClear();
    act(() => setSpeaksSteps(true));
    expect(stopSpeaking).not.toHaveBeenCalled();
    act(() => setSpeaksSteps(false));
    expect(stopSpeaking).toHaveBeenCalled();
  });

  it('does not take its own voice for a phone call', () => {
    mount();
    startOne();
    const takeTheSound = () => {
      act(() => sound.become('interrupted'));
      act(() => vi.advanceTimersByTime(1500));
    };
    isSpeaking.mockReturnValueOnce(true);
    takeTheSound();
    expect(play.run.pausedAt).toBe(null);
    act(() => sound.become('running'));
    takeTheSound();
    expect(play.run.pausedAt).not.toBe(null);
  });

  it('tells the device each step change while in the background, and takes it back on return', () => {
    mount();
    startOne();

    act(() => setVisibility('hidden'));
    expect(scheduleStepAlerts).toHaveBeenCalledTimes(1);
    const alerts = scheduleStepAlerts.mock.calls[0][0];
    expect(alerts.map((a) => a.title)).toEqual(['Row', 'Rest 0:30', 'Plank']);
    expect(scheduleStepAlerts.mock.calls[0][1]).toBe(7); // so a pause on their Watch can take them back

    act(() => setVisibility('visible'));
    expect(cancelStepAlerts).toHaveBeenCalled();
  });

  it('pauses for a phone call while on screen', () => {
    mount();
    startOne();

    act(() => sound.become('interrupted'));
    act(() => vi.advanceTimersByTime(1500));
    expect(play.run.pausedAt).not.toBeNull();
  });

  // iOS says "interrupted" for a lock too, and sometimes before the page hears that it is hidden (Nate, 2026-12-29).
  it('keeps going when the phone locks, whichever the page hears of first', () => {
    mount();
    startOne();

    act(() => sound.become('interrupted'));
    act(() => setVisibility('hidden'));
    act(() => vi.advanceTimersByTime(5000));
    expect(play.run.pausedAt).toBeNull();
    expect(scheduleStepAlerts.mock.calls[0][0]).toHaveLength(3);

    act(() => setVisibility('visible'));
    act(() => vi.advanceTimersByTime(1500));
    expect(play.run.pausedAt).toBeNull();
  });

  // The page wakes for the Watch's tap with its own clock far behind. Its first tick must not put its old place
  // back over it (Nate, 2026-12-29: Start on the Watch jumped back to the rest).
  it('keeps a tap from the Watch when the page wakes up behind', () => {
    mount();
    startOne();
    const { key, people } = play.run;
    const startedAt = play.run.startedAt;
    const tappedAt = startedAt + (GET_READY_SECONDS + 65) * 1000; // five seconds into the rest
    const plankFrom = { seg: 3, segStartedAt: tappedAt, pausedAt: null, extra: 0, startedAt, pausedMs: 0, lastActionAt: tappedAt, over: false, endedAt: null, results: { 0: { seconds: 60, skipped: false, endedAt: tappedAt - 5000, clockTimed: true } }, undone: {} };

    vi.setSystemTime(tappedAt + 500);
    act(() => {
      play.takeFromWatch({ personId: 7, run: { key: people[0].runKey, routineId: 6, startedAt }, state: plankFrom });
      vi.advanceTimersByTime(300);
    });

    expect(play.run).toMatchObject({ key, seg: 3, segStartedAt: tappedAt });
    expect(play.run.results[0][7].seconds).toBe(60);
  });

  it('keeps going when the lock froze the page before it heard that it was hidden', () => {
    mount();
    startOne();

    act(() => sound.become('interrupted'));
    vi.setSystemTime(Date.now() + 60_000); // no time passes for a frozen page's timers
    act(() => vi.advanceTimersByTime(1500));
    expect(play.run.pausedAt).toBeNull();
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

describe('following a family routine on your own phone (phase 6)', () => {
  const FAMILY = { id: 6, name: 'Intervals', family: true };

  function startFamily() {
    act(() =>
      play.start({
        routine: FAMILY,
        steps: STEPS,
        people: [
          { personId: 7, freshWorkout: true },
          { personId: 8, freshWorkout: false },
        ],
        activePersonId: 7,
      }),
    );
  }

  it('the starter publishes its run and invites everyone picked, once', () => {
    mount();
    startFamily();
    expect(sync.publish.key).toBe(play.run.people[0].groupKey);
    const body = sync.publish.nextBody();
    expect(body).toMatchObject({ personId: 7, routineId: 6, status: 'playing', invite: [7, 8] });
    expect(JSON.parse(body.state)).toMatchObject({ v: 1, seg: 0, routineName: 'Intervals' });
    act(() => sync.publish.onView({ serverNow: new Date().toISOString(), status: 'playing', members: [] }, 0));
    expect(sync.publish.nextBody().invite).toEqual([]);
  });

  // A family run an older build started (people carry the group key; the run has no `group`), brought
  // back on this build: published, so anyone can Join, but nobody is invited, since nobody chose to
  // notify anyone when it started.
  it('a family run restored from before phase 6 is published but invites nobody', () => {
    saveTimedRun(42, 3, {
      v: 1,
      key: 'group-old',
      routineId: 6,
      routineName: 'Intervals',
      startedAt: Date.now(),
      steps: STEPS,
      people: [
        { personId: 7, runKey: 'run-7', groupKey: 'group-old', startedAt: new Date().toISOString(), freshWorkout: true, from: 0, to: null },
        { personId: 8, runKey: 'run-8', groupKey: 'group-old', startedAt: new Date().toISOString(), freshWorkout: true, from: 0, to: null },
      ],
      seg: 0,
      segStartedAt: Date.now(),
      pausedAt: null,
      extra: 0,
      results: {},
      status: 'playing',
      endedAt: null,
      lastActionAt: Date.now(),
    });
    mount();
    act(() => vi.advanceTimersByTime(300));
    expect(sync.publish.key).toBe('group-old');
    expect(sync.publish.nextBody().invite).toEqual([]);
  });

  it('a routine started for one person still gets a group, so others can join it', () => {
    mount();
    act(() => play.start({ routine: FAMILY, steps: STEPS, people: [{ personId: 7, freshWorkout: true }], activePersonId: 7 }));
    expect(appState.startRoutine.mock.calls[0][1].groupKey).toEqual(expect.any(String));
    expect(sync.publish).not.toBeNull();
  });

  it('a person following on their own phone leaves this run, and their routine is handed off, not ended', () => {
    mount();
    startFamily();
    const sam = play.run.people.find((p) => p.personId === 8);
    act(() =>
      sync.publish.onView({ status: 'playing', members: [{ personId: 8, followState: 'following', seg: 0 }] }, 0),
    );
    expect(appState.handOffRoutineRun).toHaveBeenCalledWith(8, sam.runKey);
    expect(play.includes(8)).toBe(false);
    expect(play.includes(7)).toBe(true);
  });

  it('a tap is sent at once, and a run that has not changed keeps its version (Duet, Dec 17)', () => {
    mount();
    startFamily();
    const first = sync.publish.nextBody();
    act(() => sync.publish.onView({ serverNow: new Date().toISOString(), status: 'playing', members: [] }, 40));
    // Nothing changed, and the clock offset moved by less than the slack: the same version, the same run.
    const again = sync.publish.nextBody();
    expect(again.version).toBe(first.version);
    expect(again.state).toBe(first.state);
    const before = sync.publish.sentNow;

    act(() => vi.advanceTimersByTime(12_000)); // into the row, past the get-ready
    act(() => play.pause());
    expect(sync.publish.sentNow).toBeGreaterThan(before);
    const paused = sync.publish.nextBody();
    expect(paused.version).toBeGreaterThan(first.version);
    expect(JSON.parse(paused.state).pausedAt).not.toBeNull();
  });

  it('a clock offset that moves past the slack sends the run again in the new one', () => {
    mount();
    startFamily();
    const first = sync.publish.nextBody();
    act(() => sync.publish.onView({ serverNow: new Date().toISOString(), status: 'playing', members: [] }, 5000));
    const moved = sync.publish.nextBody();
    expect(moved.version).toBeGreaterThan(first.version);
    expect(JSON.parse(moved.state).startedAt - JSON.parse(first.state).startedAt).toBe(5000);
  });

  it('stops publishing once its review has been published', () => {
    mount();
    startFamily();
    act(() => play.end());
    expect(sync.publish.nextBody().status).toBe('review');
    act(() => sync.publish.onView({ status: 'review', members: [] }, 0));
    expect(sync.publish.stopped).toBe(true);
  });

  // Discarded or saved before the group heard the review: it stayed live on the server, and everyone
  // else was offered "Nate is doing this now" for a routine that was over.
  it('tells the group the run is over when it is cleared before its review was published', () => {
    mount();
    startFamily();
    const before = sync.publish.nextBody().version;
    act(() => play.end());
    act(() => play.clear());
    expect(sync.closed).toHaveLength(1);
    expect(sync.closed[0]).toMatchObject({ key: sync.publish.key, stopped: false, body: { status: 'review' } });
    expect(sync.closed[0].body.version).toBeGreaterThan(before);
  });

  it('says nothing more when the group already has the review', () => {
    mount();
    startFamily();
    act(() => play.end());
    act(() => sync.publish.onView({ status: 'review', members: [] }, 0));
    act(() => play.clear());
    expect(sync.closed).toHaveLength(0);
  });

  function starterView(run, overrides = {}) {
    return {
      groupKey: 'g-1',
      routineName: 'Intervals',
      starterName: 'Nate',
      status: 'playing',
      serverNow: new Date().toISOString(),
      state: JSON.stringify({
        v: 1,
        key: 'g-1',
        routineId: 6,
        routineName: 'Intervals',
        steps: STEPS,
        rounds: 1,
        roundRest: null,
        startedAt: Date.now(),
        seg: 0,
        segStartedAt: Date.now(),
        pausedAt: null,
        extra: 0,
        pausedMs: 0,
        checks: [],
        status: 'playing',
        endedAt: null,
        finished: false,
        lastActionAt: Date.now(),
        people: [{ personId: 8, runKey: 'sam-run', from: 0, to: null, freshWorkout: true }],
        log: {},
        ...run,
      }),
      members: [],
      ...overrides,
    };
  }

  it('joins as the person, with the run the starter named for them, and starts their workout', () => {
    mount();
    let answer;
    act(() => {
      answer = play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    expect(answer).toBe('joined');
    expect(appState.startRoutine).toHaveBeenCalledWith(6, expect.objectContaining({ key: 'sam-run', personId: 8, groupKey: 'g-1' }));
    expect(dispatchDurableWrite).toHaveBeenCalledWith(
      client,
      ['startWorkout'],
      expect.objectContaining({ personId: 8, routineRun: expect.objectContaining({ key: 'sam-run', groupKey: 'g-1' }) }),
    );
    expect(play.following).toBe(true);
    expect(play.role).toBe('follower');
    expect(where.pathname).toBe('/app/play');
    expect(sync.watch.nextBody()).toEqual({ personId: 8, seg: 0, state: 'following' });
  });

  // 2.7's end user test, TMR-F9: nobody ticked them, and their player showed no target at all.
  it('brings their own targets when they join without being picked, also after the next news from the starter', () => {
    held.routines = [{ id: 6, name: 'Intervals', exercises: STEPS.map((s) => ({ id: s.stepId, exerciseId: s.exerciseId, exerciseName: s.exerciseName, targetWeight: 50, targetUnit: 'lb', targetReps: 12 })) }];
    const view = starterView({ steps: STEPS.map((s) => ({ ...s, round: 1, targets: {} })), people: [{ personId: 7, runKey: 'nate', from: 0, to: null }] });
    mount();
    act(() => play.follow({ view, personId: 8, offset: 0 }));
    const aim = () => play.run.steps[0].targets[8];
    expect(aim()).toMatchObject({ weight: 50, reps: 12 });
    act(() => sync.watch.onView({ ...view, state: JSON.stringify({ ...JSON.parse(view.state), seg: 1 }) }, 0));
    expect(play.run.seg).toBe(1);
    expect(aim()).toMatchObject({ weight: 50, reps: 12 });
    held.routines = undefined;
  });

  // The program counted it, and History didn't say which (Duet, 2027-01-01, R14).
  it('tells the server the program it is their next workout in', () => {
    const program = { programId: 3, workoutId: 31, lap: 1, name: 'Strong', weekNumber: 2 };
    const view = starterView({ people: [{ personId: 8, runKey: 'sam-run', from: 0, to: null, freshWorkout: true, program }] });
    mount();
    act(() => {
      play.follow({ view, personId: 8, offset: 0 });
    });
    expect(play.run.people[0].program).toEqual(program);
    expect(dispatchDurableWrite.mock.calls[0][2].routineRun).toMatchObject({ programWorkoutId: 31, programWeek: 2 });
  });

  it('keeps the workout the server put the run in, for the review to ask about', async () => {
    dispatchDurableWrite.mockResolvedValueOnce({ id: 77, startedAt: new Date().toISOString(), endedAt: null });
    mount();
    await act(async () => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    expect(play.run.people[0]).toMatchObject({ personId: 8, runKey: 'sam-run', sessionId: 77 });
    // And a later snapshot from the starter doesn't drop it.
    act(() => sync.watch.onView(starterView({ seg: 1 }), 0));
    expect(play.run.seg).toBe(1);
    expect(play.run.people[0].sessionId).toBe(77);
  });

  // The follow link's screen is the way IN, not a place to come back to: Back (Minimize) from the
  // player goes to where the person was before it. Pushed, Back landed on the follow page, which
  // joined again and reopened the player, so Minimize did nothing on a joined phone.
  it('joining replaces the follow link, so Back leaves the player for where the person was', () => {
    mount(['/app/routines', '/app/follow/g-1']);
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    expect(where.pathname).toBe('/app/play');
    act(() => nav(-1));
    expect(where.pathname).toBe('/app/routines');
    // And once more from the follow link with the run already here (back after Leave).
    act(() => nav('/app/follow/g-1'));
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    expect(where.pathname).toBe('/app/play');
    act(() => nav(-1));
    expect(where.pathname).toBe('/app/routines');
  });

  it('a following phone takes the starter\'s pause, and its own controls do nothing', () => {
    mount();
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    act(() => play.skip());
    expect(play.run.seg).toBe(0);
    act(() => sync.watch.onView(starterView({ pausedAt: Date.now() }), 0));
    expect(play.run.pausedAt).toBe(Date.now());
  });

  it('Leave goes to its own review and tells the group once; coming back follows again', () => {
    mount();
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    act(() => play.leave());
    expect(play.run.status).toBe(REVIEW);
    expect(sync.watch.nextBody()).toMatchObject({ state: 'left' });
    act(() => sync.watch.onView(starterView(), 0));
    expect(sync.watch.stopped).toBe(true);
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    expect(play.following).toBe(true);
    expect(play.isPlaying).toBe(true);
  });

  it('Continue on your own gives the phone its controls back', () => {
    mount();
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    act(() => play.continueOnOwn());
    expect(play.following).toBe(false);
    act(() => play.skip());
    expect(play.run.seg).toBe(1);
    expect(sync.watch.nextBody()).toMatchObject({ state: 'own' });
  });

  // V151: the starter's phone says "Finished on their own" rather than "Left at step 3" (Duet, Dec 16).
  it('says it finished when it ran the rest on its own to the end; a plain Leave does not', () => {
    mount();
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    act(() => play.leave());
    expect(sync.watch.nextBody()).toEqual({ personId: 8, seg: expect.any(Number), state: 'left' });
  });

  it('a phone that went its own way and reached the end leaves as finished', () => {
    mount();
    act(() => {
      play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    act(() => play.continueOnOwn());
    for (let i = 0; i < 10 && play.run.status === 'playing'; i += 1) act(() => play.skip());
    expect(play.run.status).toBe('review');
    expect(sync.watch.nextBody()).toMatchObject({ state: 'left', finished: true });
  });

  it('refuses to join while another run is on this device', () => {
    mount();
    startOne();
    let answer;
    act(() => {
      answer = play.follow({ view: starterView(), personId: 8, offset: 0 });
    });
    expect(answer).toBe('busy');
  });
});
