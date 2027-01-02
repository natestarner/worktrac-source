import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoutineStart } from './useRoutineStart';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useLiveSession } from '../../hooks/useLiveSession';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';

// The one start for every routine (phase 2b). A routine starts for the person on screen, as before,
// unless it is a family routine, the household has early access, members see each other and this
// login can log for two or more people: then "Who's doing this?" asks first.

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: vi.fn() }));
// The routines list is read from the cache each test seeds; a fetch never answers.
vi.mock('../../api/routines', () => ({ listRoutines: vi.fn(() => new Promise(() => {})) }));
const startedTheirOwn = vi.fn();
vi.mock('../../lib/groupRunSync', () => ({ startedTheirOwn: (...args) => startedTheirOwn(...args) }));
const openConfirm = vi.fn();
const clearRestTimer = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ openConfirm, clearRestTimer }) }));
// The timed routine player (phase 4). Nothing playing unless a test says so.
let timedPlay;
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => timedPlay }));

const FAMILY = { id: 4, name: 'Family Night', family: true, lastTogether: [], exercises: [{ exerciseId: 11 }] };
const PLAIN = { id: 5, name: 'Push Day', family: false, lastTogether: [], exercises: [{ exerciseId: 12 }] };
const PEOPLE = [
  { id: 7, name: 'Nate' },
  { id: 8, name: 'Max' },
  { id: 9, name: 'Lily' },
];
const OWNER = {
  account: { id: 42, earlyAccess: ['family_routines'], membersSeeEveryone: true },
  people: PEOPLE,
  membership: { accountRole: 'OWNER', personId: 7 },
};

let appState;
let start;
let hook;
let startNew;
let joinable;
const where = { pathname: null };

function Harness() {
  const starts = useRoutineStart({ goToLogWhenEmpty: true, joinable });
  const { whoSheet } = starts;
  hook = starts;
  start = starts.startRoutine;
  startNew = starts.startNew;
  where.pathname = useLocation().pathname;
  return whoSheet;
}

function mount() {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/routines']}>
        <Routes>
          <Route path="*" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  appState = {
    activePersonId: 7,
    startRoutine: vi.fn(),
    startRoutineTogether: vi.fn(),
    activeRoutinesByPerson: {},
    setLastLogPath: vi.fn(),
    setRestTimer: vi.fn(),
  };
  joinable = null;
  timedPlay = { run: null, isPlaying: false, inReview: false, start: vi.fn(), openPlayer: vi.fn(), includes: () => false };
  useAppState.mockImplementation(() => appState);
  useAuth.mockReturnValue(OWNER);
  useLiveSession.mockReturnValue({ session: null });
});

afterEach(() => queryClient.clear());

describe('useRoutineStart', () => {
  it('starts a routine that is not Family for the person on screen, with no question', () => {
    mount();

    act(() => start(PLAIN));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appState.startRoutine).toHaveBeenCalledWith(5, { routineName: 'Push Day', freshWorkout: true });
    expect(where.pathname).toBe('/app/log/exercise/12');
  });

  // Two starts of one workout save it twice (Duet, 2027-01-01, R10).
  it('asks about joining somebody who is doing it now, before anything starts', () => {
    joinable = new Map([['4', { groupKey: 'g-1', starterName: 'Max', routineId: 4 }]]);
    mount();

    act(() => start(FAMILY));

    const [, join, options] = openConfirm.mock.calls[0];
    expect(options).toMatchObject({ title: 'Max is doing this now', confirmLabel: 'Join' });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => options.other.run());
    expect(screen.getByRole('dialog', { name: "Who's doing this?" })).toBeTruthy();
    act(() => join());
    expect(where.pathname).toBe('/app/follow/g-1');

    act(() => start(PLAIN));
    expect(openConfirm).toHaveBeenCalledTimes(1);
  });

  it('asks who is doing a family routine, with just the starter ticked the first time', () => {
    mount();

    act(() => start(FAMILY));

    expect(screen.getByRole('dialog', { name: "Who's doing this?" })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Nate' }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Max' }).checked).toBe(false);
    expect(appState.startRoutine).not.toHaveBeenCalled();
    expect(appState.startRoutineTogether).not.toHaveBeenCalled();
  });

  it("ticks last time's group, leaving out anyone this login can no longer log for", () => {
    useAuth.mockReturnValue({ ...OWNER, people: PEOPLE.slice(0, 2) });
    mount();

    act(() => start({ ...FAMILY, lastTogether: [8, 9] }));

    expect(screen.getByRole('checkbox', { name: 'Nate' }).checked).toBe(false);
    expect(screen.getByRole('checkbox', { name: 'Max' }).checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Lily' })).toBeNull();
  });

  it("catches up with last time's group when the list refreshes after the sheet opened", async () => {
    // Opened straight after a reload: the restored list predates Lily's set (nightly, Dec 18).
    queryClient.setQueryData(queryKeys.routines(7), [{ ...FAMILY, lastTogether: [7] }]);
    mount();
    act(() => start({ ...FAMILY, lastTogether: [7] }));
    expect(screen.getByRole('checkbox', { name: 'Lily' }).checked).toBe(false);

    await act(async () => {
      queryClient.setQueryData(queryKeys.routines(7), [{ ...FAMILY, lastTogether: [7, 9] }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole('checkbox', { name: 'Nate' }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Lily' }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Max' }).checked).toBe(false);
  });

  it('never replaces a choice made by hand when the list refreshes', async () => {
    queryClient.setQueryData(queryKeys.routines(7), [{ ...FAMILY, lastTogether: [7] }]);
    mount();
    act(() => start({ ...FAMILY, lastTogether: [7] }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Max' }));

    await act(async () => {
      queryClient.setQueryData(queryKeys.routines(7), [{ ...FAMILY, lastTogether: [7, 9] }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole('checkbox', { name: 'Max' }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Lily' }).checked).toBe(false);
  });

  it('starts it for everyone ticked, each with their own live workout state', () => {
    // Max is partway through a workout already; Nate (on screen) is not.
    queryClient.setQueryData(queryKeys.liveSession(8), { id: 300 });
    queryClient.setQueryData(queryKeys.routines(8), [
      { ...FAMILY, exercises: FAMILY.exercises.map((e, i) => (i === 0 ? { ...e, chosen: { exerciseId: 19, exerciseName: 'Knee Push-up' } } : e)) },
    ]);
    mount();

    act(() => start(FAMILY));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Max' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start for 2' }));

    expect(appState.startRoutineTogether).toHaveBeenCalledWith(4, {
      routineName: 'Family Night',
      people: [
        { personId: 7, freshWorkout: true, firstPath: '/app/log/exercise/11' },
        // Max does another exercise at the first step.
        { personId: 8, freshWorkout: false, firstPath: '/app/log/exercise/19' },
      ],
      firstPath: '/app/log/exercise/11',
      activePersonId: 7,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(where.pathname).toBe('/app/log/exercise/11');
  });

  it('hands the device to the first person ticked when the starter is not doing it', () => {
    mount();

    act(() => start(FAMILY));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nate' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lily' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start for Lily' }));

    expect(appState.startRoutineTogether).toHaveBeenCalledWith(
      4,
      expect.objectContaining({ people: [{ personId: 9, freshWorkout: true, firstPath: '/app/log/exercise/11' }], activePersonId: 9 }),
    );
    // AppShell's person switch opens Lily's first step; this screen does not navigate itself.
    expect(where.pathname).toBe('/app/routines');
  });

  it('closing the question starts nothing', () => {
    mount();

    act(() => start(FAMILY));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appState.startRoutine).not.toHaveBeenCalled();
    expect(appState.startRoutineTogether).not.toHaveBeenCalled();
  });

  // A ready-made workout or somebody's link, not in anyone's list yet (Nate, 2026-12-30: "tap Start, tick who's in, go").
  describe('one that is not saved yet', () => {
    const NEW = { name: 'Full Body Starter', exercises: [{ exerciseName: 'Air Squat' }] };
    const SAVED = { id: 60, name: 'Full Body Starter', family: true, exercises: [{ exerciseId: 21 }] };
    const tap = (name) => fireEvent.click(screen.getByRole('checkbox', { name }));

    it('alone, saves it and opens its first step, with no question', async () => {
      useAuth.mockReturnValue({ ...OWNER, people: PEOPLE.slice(0, 1) });
      const save = vi.fn(async () => SAVED);
      mount();
      await act(async () => startNew(NEW, save));
      expect(save).toHaveBeenCalledWith([7]);
      expect(appState.startRoutine).toHaveBeenCalledWith(60, { routineName: 'Full Body Starter', freshWorkout: true });
      expect(where.pathname).toBe('/app/log/exercise/21');
    });

    it('asks who is in before anything is saved, says where it is saved, and starts for them', async () => {
      const save = vi.fn(async () => SAVED);
      mount();
      await act(async () => startNew(NEW, save));
      const dialog = screen.getByRole('dialog', { name: "Who's doing this?" });
      expect(save).not.toHaveBeenCalled();
      expect(dialog).toHaveTextContent('Saved to Nate’s routines.');
      tap('Max');
      expect(dialog).toHaveTextContent('Saved to everyone’s routines.');
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start for 2' })));
      expect(save).toHaveBeenCalledWith([7, 8]);
      expect(appState.startRoutineTogether).toHaveBeenCalledWith(60, expect.objectContaining({ activePersonId: 7 }));
      expect(appState.startRoutineTogether.mock.calls[0][1].people.map((p) => p.personId)).toEqual([7, 8]);
    });

    it('only for somebody else, opens their first step', async () => {
      const save = vi.fn(async () => ({ ...SAVED, family: false }));
      mount();
      await act(async () => startNew(NEW, save));
      tap('Nate');
      tap('Max');
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Start/ })));
      expect(save).toHaveBeenCalledWith([8]);
      expect(where.pathname).toBe('/app/log/exercise/21');
    });

    it('starts nothing when it could not be saved', async () => {
      useAuth.mockReturnValue({ ...OWNER, people: PEOPLE.slice(0, 1) });
      mount();
      await act(async () => startNew(NEW, async () => null));
      expect(appState.startRoutine).not.toHaveBeenCalled();
      expect(where.pathname).toBe('/app/routines');
    });

    it('saves nothing while another one plays', async () => {
      timedPlay = { ...timedPlay, run: { routineName: 'Core' }, isPlaying: true };
      const save = vi.fn();
      mount();
      await act(async () => startNew({ ...NEW, routineType: 'timed' }, save));
      expect(openConfirm).toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  describe('a family routine stays one person, with no question', () => {
    it.each([
      ['without early access', { ...OWNER, account: { ...OWNER.account, earlyAccess: [] } }],
      ['where members do not see each other', { ...OWNER, account: { ...OWNER.account, membersSeeEveryone: false } }],
      ['for a login that can log only for itself', {
        ...OWNER,
        membership: { accountRole: 'MEMBER', personId: 8 },
      }],
      ['in a household of one', { ...OWNER, people: [PEOPLE[0]] }],
    ])('%s', (_label, auth) => {
      useAuth.mockReturnValue(auth);
      mount();

      act(() => start(FAMILY));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(appState.startRoutine).toHaveBeenCalledWith(4, { routineName: 'Family Night', freshWorkout: true });
    });
  });

  // Phase 3: a timed routine with a Countdown step that has no time warns once, and starts only on
  // "Start anyway". Those steps then run as Until done; nothing is saved.
  describe('a timed routine with steps that have no time', () => {
    const TIMED = {
      id: 6,
      name: 'Intervals',
      family: false,
      routineType: 'timed',
      lastTogether: [],
      exercises: [
        { exerciseId: 21, stepMode: 'countdown', durationSeconds: 60 },
        { exerciseId: 22, stepMode: 'countdown', durationSeconds: null },
        { exerciseId: 23, stepMode: 'until_done', durationSeconds: null },
      ],
    };

    it('asks once, and starts only on Start anyway', () => {
      mount();
      act(() => start(TIMED));
      expect(appState.startRoutine).not.toHaveBeenCalled();
      expect(openConfirm).toHaveBeenCalledTimes(1);
      const [message, onConfirm, options] = openConfirm.mock.calls[0];
      expect(options).toEqual({ title: '1 step has no time set', confirmLabel: 'Start anyway', destructive: false });
      expect(message).toBe('It will wait for you instead of counting down.');
      act(() => onConfirm());
      expect(appState.startRoutine).toHaveBeenCalledWith(6, { routineName: 'Intervals', freshWorkout: true });
      expect(where.pathname).toBe('/app/log/exercise/21');
    });

    it('counts every untimed Countdown', () => {
      mount();
      const two = { ...TIMED, exercises: [...TIMED.exercises, { exerciseId: 24, stepMode: 'countdown' }] };
      act(() => start(two));
      expect(openConfirm.mock.calls[0][2].title).toBe('2 steps have no time set');
      expect(openConfirm.mock.calls[0][0]).toBe('They will wait for you instead of counting down.');
    });

    it('starts at once when every Countdown has a time, and never asks about a routine that is not timed', () => {
      mount();
      act(() => start({ ...TIMED, exercises: [TIMED.exercises[0], TIMED.exercises[2]] }));
      act(() => start({ ...TIMED, routineType: 'standard' }));
      expect(openConfirm).not.toHaveBeenCalled();
      expect(appState.startRoutine).toHaveBeenCalledTimes(2);
    });

    it('asks first, then who is doing a family timed routine', () => {
      mount();
      act(() => start({ ...TIMED, family: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
      act(() => openConfirm.mock.calls[0][1]());
      expect(screen.getByRole('dialog', { name: "Who's doing this?" })).toBeInTheDocument();
      expect(appState.startRoutine).not.toHaveBeenCalled();
    });
  });

  // Phase 4: a timed routine opens the player, for the household with early access to it; and while a
  // timed routine plays (or waits for its review) on this device, the start offers the player.
  describe('the timed routine player', () => {
    const TIMED = {
      id: 6,
      name: 'Intervals',
      family: false,
      routineType: 'timed',
      lastTogether: [],
      exercises: [
        { id: 61, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, targetWeight: 50, targetReps: 10, targetUnit: 'lb' },
        { id: 62, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null },
      ],
    };
    const WITH_TIMED = { ...OWNER, account: { ...OWNER.account, earlyAccess: ['family_routines', 'timed_routines'] } };

    it('opens the player instead of the first step, with each step as it is now and the rest timer stopped', () => {
      useAuth.mockReturnValue(WITH_TIMED);
      queryClient.setQueryData(queryKeys.routines(7), [TIMED]);
      mount();

      act(() => start(TIMED));

      expect(appState.startRoutine).not.toHaveBeenCalled();
      expect(where.pathname).toBe('/app/routines');
      expect(timedPlay.start).toHaveBeenCalledTimes(1);
      const [{ routine, steps, people, activePersonId }] = timedPlay.start.mock.calls[0];
      expect(routine).toBe(TIMED);
      expect(people).toEqual([{ personId: 7, freshWorkout: true }]);
      expect(activePersonId).toBe(7);
      expect(steps.map((s) => [s.stepId, s.durationSeconds])).toEqual([
        [61, 60],
        [62, null],
      ]);
      expect(steps[0].targets[7]).toEqual({ weight: 50, unit: 'lb', reps: 10 });
      expect(clearRestTimer).toHaveBeenCalledWith(7);
      expect(appState.setRestTimer).toHaveBeenCalledWith({ personId: 7 });
    });

    it('starts a timed routine as before for a household without the early access', () => {
      mount();
      act(() => start(TIMED));
      expect(timedPlay.start).not.toHaveBeenCalled();
      expect(appState.startRoutine).toHaveBeenCalledTimes(1);
    });

    it('plays a family timed routine for everyone ticked', () => {
      useAuth.mockReturnValue(WITH_TIMED);
      mount();

      act(() => start({ ...TIMED, family: true }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'Max' }));
      fireEvent.click(screen.getByRole('button', { name: 'Start for 2' }));

      expect(appState.startRoutineTogether).not.toHaveBeenCalled();
      const [{ people }] = timedPlay.start.mock.calls[0];
      expect(people.map((p) => p.personId)).toEqual([7, 8]);
      expect(screen.queryByRole('dialog', { name: "Who's doing this?" })).toBeNull();
    });

    it('tells the phone somebody is doing it on that these started their own, once they have', () => {
      useAuth.mockReturnValue(WITH_TIMED);
      joinable = new Map([[String(TIMED.id), { groupKey: 'g-1', starterName: 'Lily', routineId: TIMED.id }]]);
      mount();
      act(() => start({ ...TIMED, family: true }));
      act(() => openConfirm.mock.calls[0][2].other.run());
      fireEvent.click(screen.getByRole('checkbox', { name: 'Max' }));
      expect(startedTheirOwn).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Start for 2' }));
      expect(startedTheirOwn.mock.calls).toEqual([['g-1', [7, 8]]]);
    });

    it('offers the player instead of starting anything while one plays', () => {
      useAuth.mockReturnValue(WITH_TIMED);
      timedPlay = { ...timedPlay, run: { routineName: 'Legs' }, isPlaying: true };
      mount();

      act(() => start(PLAIN));

      expect(appState.startRoutine).not.toHaveBeenCalled();
      const [, onConfirm, options] = openConfirm.mock.calls[0];
      expect(options).toMatchObject({ title: 'Legs is still playing', confirmLabel: 'Open player' });
      onConfirm();
      expect(timedPlay.openPlayer).toHaveBeenCalled();
    });

    it('names whose routine it is when it is not the one on screen', () => {
      useAuth.mockReturnValue(WITH_TIMED);
      const run = { routineName: 'Legs', people: [{ personId: 8 }] };
      timedPlay = { ...timedPlay, run, isPlaying: true };
      mount();
      act(() => start(TIMED));
      expect(openConfirm.mock.calls[0][2].title).toBe('Max’s Legs is still playing');
    });

    it('holds another timed routine while a review waits, but not a routine that is not timed', () => {
      useAuth.mockReturnValue(WITH_TIMED);
      timedPlay = { ...timedPlay, run: { routineName: 'Legs' }, inReview: true };
      mount();

      act(() => start(TIMED));
      expect(openConfirm.mock.calls[0][2]).toMatchObject({ title: "Legs isn't saved yet", confirmLabel: 'Review it' });
      expect(timedPlay.start).not.toHaveBeenCalled();

      act(() => start(PLAIN));
      expect(appState.startRoutine).toHaveBeenCalledWith(5, { routineName: 'Push Day', freshWorkout: true });
    });
  });

  // Two people can be at different places of one program.
  it('counts for each person as their own next workout, or the one they missed when it is done together', () => {
    const at = (entries) => [{
      id: 3, timesAround: 1, workouts: [{ id: 21, week: 1, routineId: 4 }, { id: 22, week: 2, routineId: 6 }, { id: 23, week: 3, routineId: 4 }],
      mine: { startedAt: '2026-12-20T10:00:00Z', entries: entries.map((workoutId) => ({ key: `k${workoutId}`, kind: 'DONE', lap: 1, week: 1, workoutId, happenedAt: `2026-12-21T10:00:${workoutId}Z` })) },
    }];
    queryClient.setQueryData(queryKeys.programs(7), at([]));
    queryClient.setQueryData(queryKeys.programs(8), at([21, 22]));
    queryClient.setQueryData(queryKeys.programs(9), at([21]));
    const slot = (week, workoutId) => ({ programId: 3, lap: 1, week, weekNumber: week, workoutId });
    const counts = () => appState.startRoutineTogether.mock.lastCall[1].people.map((p) => [p.personId, p.program]);
    mount();

    act(() => start({ ...FAMILY, lastTogether: [7, 8, 9] }));
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(counts()).toEqual([[7, slot(1, 21)], [8, slot(3, 23)], [9, undefined]]);

    // Tapped early, on the program's page: that one, for whoever tapped it and for who is behind (Nate, 2027-01-01).
    act(() => start({ ...FAMILY, lastTogether: [7, 8, 9] }, { slot: slot(3, 23), people: [7, 8, 9] }));
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(counts()).toEqual([[7, slot(3, 23)], [8, slot(3, 23)], [9, slot(3, 23)]]);

    // Opened with nothing tapped, it is still the program's for 7, so for 8, who missed the one before, as well.
    queryClient.setQueryData(queryKeys.programs(7), at([21, 22]));
    queryClient.setQueryData(queryKeys.programs(8), at([21]));
    queryClient.setQueryData(queryKeys.programs(9), [{ ...at([])[0], mine: null }]); // never started it: nothing
    act(() => start({ ...FAMILY, lastTogether: [7, 8, 9] }));
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(counts()).toEqual([[7, slot(3, 23)], [8, slot(3, 23)], [9, undefined]]);
  });

  it('gives each person in the player the numbers of their own week', () => {
    const step = { id: 61, exerciseId: 11, targetWeight: 40, targetUnit: 'lb', targetReps: 10, ownTarget: true };
    const timed = { ...FAMILY, routineType: 'timed', exercises: [step], lastTogether: [7, 8, 9] };
    const week = (id, n, targetWeight) => ({ id, week: n, routineId: 4, targets: [{ stepId: 61, targetWeight, targetUnit: 'lb', targetReps: 8 }] });
    const at = (entries) => [{ id: 3, timesAround: 1, workouts: [week(21, 1, 50), week(22, 2, 60)], mine: { startedAt: '2026-12-20T10:00:00Z', entries } }];
    const did = [{ key: 'k', kind: 'DONE', lap: 1, week: 1, workoutId: 21, happenedAt: '2026-12-21T10:00:00Z' }];
    for (const [id, programs] of [[7, at([])], [8, at(did)], [9, []]]) {
      queryClient.setQueryData(queryKeys.programs(id), programs);
      queryClient.setQueryData(queryKeys.routines(id), [timed]);
    }
    useAuth.mockReturnValue({ ...OWNER, account: { ...OWNER.account, earlyAccess: ['family_routines', 'timed_routines'] } });
    mount();
    act(() => start(timed));
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    const { steps, people } = timedPlay.start.mock.lastCall[0];
    expect(people.map((p) => p.program?.workoutId)).toEqual([21, 22, undefined]);
    expect([7, 8, 9].map((id) => steps[0].targets[id].weight)).toEqual([50, 60, 40]);
  });

  // Nate, 2027-01-01: "start this week's version".
  it('starts the program’s own copy of a listed routine when that is their next workout', () => {
    const copy = { ...PLAIN, id: 50, programId: 3, listedRoutineId: 5, exercises: [{ exerciseId: 77 }] };
    queryClient.setQueryData(queryKeys.routines(7), [PLAIN, copy]);
    queryClient.setQueryData(queryKeys.programs(7), [{ id: 3, timesAround: 1, people: [7], workouts: [{ id: 21, week: 1, routineId: 50 }], mine: { startedAt: '2026-12-20T10:00:00Z', entries: [] } }]);
    mount();
    act(() => start(PLAIN));
    expect(appState.startRoutine).toHaveBeenCalledWith(50, expect.objectContaining({ program: expect.objectContaining({ workoutId: 21 }) }));
    expect(where.pathname).toBe('/app/log/exercise/77');
  });

  it('says who has already done that workout', () => {
    const at = (entries) => [{ id: 3, timesAround: 1, workouts: [{ id: 21, week: 1, routineId: 4 }, { id: 22, week: 1, routineId: 6 }], mine: { startedAt: '2026-12-20T10:00:00Z', entries } }];
    const did = [{ key: 'k', kind: 'DONE', lap: 1, week: 1, workoutId: 21, happenedAt: '2026-12-21T10:00:00Z' }];
    queryClient.setQueryData(queryKeys.programs(8), at(did));
    queryClient.setQueryData(queryKeys.programs(9), at([]));
    mount();
    act(() => start(FAMILY, { slot: { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 21 }, people: [7, 8, 9] }));
    expect(screen.getByRole('checkbox', { name: 'Max' })).toHaveAccessibleDescription('Already done. It won’t count again.');
    expect(screen.getByRole('checkbox', { name: 'Lily' })).not.toHaveAccessibleDescription();
  });

  it('goes back to the workout under way, and asks before another takes its place', () => {
    const going = (program, hoursAgo = 1) => ({ ...appState, activeRoutineId: 5, routineIndex: 0, routineLoggedSteps: [0], routineRun: { program, startedAt: new Date(Date.now() - hoursAgo * 3600e3).toISOString() }, activeRoutinesByPerson: { 7: { routineId: 5, routineName: 'Push Day' } } });
    const slot = (workoutId) => ({ programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId });
    appState = going(slot(21));
    mount();
    act(() => start(PLAIN, { slot: slot(21), people: [] }));
    expect(where.pathname).toBe('/app/log/exercise/12');
    expect(openConfirm).not.toHaveBeenCalled();
    // The same routine, as another week's workout.
    act(() => start(PLAIN, { slot: slot(25), people: [] }));
    expect(openConfirm).toHaveBeenCalledWith('Push Day will take its place. The sets you logged are kept.', expect.any(Function), expect.objectContaining({ title: 'End Push Day?' }));
    expect(appState.startRoutine).not.toHaveBeenCalled();
    // Monday's, never ended, on a Thursday: a new one, as if nothing was under way (2.7's review, 2027-01-01).
    cleanup();
    openConfirm.mockClear();
    appState = going(slot(21), 72);
    mount();
    act(() => start(PLAIN, { slot: slot(21), people: [] }));
    expect(appState.startRoutine).toHaveBeenCalledTimes(1);
    act(() => start({ ...PLAIN, id: 6 }));
    expect(openConfirm).not.toHaveBeenCalled();
    expect(appState.startRoutine).toHaveBeenCalledTimes(2);
  });

  it('goes back to a family routine under way only for a tap that says Open', () => {
    appState = { ...appState, activeRoutineId: 4, routineIndex: 0, routineLoggedSteps: [0], routineRun: { startedAt: new Date().toISOString() } };
    mount();
    act(() => start(FAMILY));
    expect(screen.getByRole('dialog', { name: "Who's doing this?" })).toBeTruthy();
    expect(where.pathname).toBe('/app/routines');
    act(() => start(FAMILY, null, { resume: true }));
    expect(where.pathname).toBe('/app/log/exercise/11');
  });

  // 2.7's end user test, JRN-F1: one child came late, and "Start for 3" began everybody's again.
  it('doesn’t tick who is in the middle of it', () => {
    appState = { ...appState, activePersonId: 9, activeRoutinesByPerson: { 7: { routineId: FAMILY.id }, 8: { routineId: FAMILY.id } } };
    mount();
    act(() => start({ ...FAMILY, lastTogether: [7, 8, 9] }));
    expect(screen.getByRole('checkbox', { name: 'Lily' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Max' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  // 2.7's end user test, RTN-F2: a card says Open, and goes back to it, also where "Who's doing this?" would ask.
  it('says what is under way, and takes them back to it', () => {
    appState = { ...appState, activeRoutineId: FAMILY.id, routineIndex: 0, routineLoggedSteps: [0], routineRun: { startedAt: new Date().toISOString() } };
    mount();
    expect(hook.isUnderWay(FAMILY)).toBe(true);
    expect(hook.isUnderWay(PLAIN)).toBe(false);
    act(() => hook.resumeRoutine(FAMILY));
    expect(where.pathname).toBe('/app/log/exercise/11');
    expect(appState.startRoutine).not.toHaveBeenCalled();
  });

  // 2.7's end user test, GAP-F8: the program moved on without a word.
  it('says that the program’s workout counts as done, when something was done in it', () => {
    queryClient.setQueryData(queryKeys.programs(7), [{ id: 3, name: 'Finn Plan', timesAround: 1, workouts: [{ id: 21, week: 1, routineId: 9 }], mine: { startedAt: '2026-12-20T10:00:00Z', entries: [] } }]);
    const going = (logged) => ({ ...appState, activeRoutineId: 9, routineIndex: 0, routineLoggedSteps: logged, routineRun: { program: { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 21 }, startedAt: new Date().toISOString() }, activeRoutinesByPerson: { 7: { routineId: 9, routineName: 'Finn Day' } } });
    appState = going([0]);
    mount();
    act(() => start(PLAIN));
    expect(openConfirm.mock.lastCall[0]).toBe('Push Day will take its place. The sets you logged are kept, and Finn Day counts as done in Finn Plan.');
    cleanup();
    openConfirm.mockClear();
    appState = going([]);
    mount();
    act(() => start(PLAIN));
    for (const [text] of openConfirm.mock.calls) expect(text).not.toContain('counts as done');
  });

  it('counts as the next workout from the Routines tab too', () => {
    queryClient.setQueryData(queryKeys.programs(7), [{ id: 3, timesAround: 1, workouts: [{ id: 21, week: 1, routineId: 5 }], mine: { startedAt: '2026-12-20T10:00:00Z', entries: [] } }]);
    mount();
    act(() => start(PLAIN));
    expect(appState.startRoutine.mock.lastCall[1].program).toEqual({ programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 21 });
  });
});
