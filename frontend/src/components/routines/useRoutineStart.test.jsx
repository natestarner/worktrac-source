import { act, fireEvent, render, screen } from '@testing-library/react';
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
const openConfirm = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ openConfirm }) }));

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
const where = { pathname: null };

function Harness() {
  const { startRoutine, whoSheet } = useRoutineStart({ goToLogWhenEmpty: true });
  start = startRoutine;
  where.pathname = useLocation().pathname;
  return whoSheet;
}

function mount() {
  render(
    <MemoryRouter initialEntries={['/app/routines']}>
      <Routes>
        <Route path="*" element={<Harness />} />
      </Routes>
    </MemoryRouter>,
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
  };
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

  it('starts it for everyone ticked, each with their own live workout state', () => {
    // Max is partway through a workout already; Nate (on screen) is not.
    queryClient.setQueryData(queryKeys.liveSession(8), { id: 300 });
    mount();

    act(() => start(FAMILY));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Max' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start for 2' }));

    expect(appState.startRoutineTogether).toHaveBeenCalledWith(4, {
      routineName: 'Family Night',
      people: [
        { personId: 7, freshWorkout: true },
        { personId: 8, freshWorkout: false },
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
      expect.objectContaining({ people: [{ personId: 9, freshWorkout: true }], activePersonId: 9 }),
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
});
