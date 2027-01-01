import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoiceStarts from './VoiceStarts';
import { isSiriTipDismissed } from './siriTipDismissal';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { listRoutines } from '../../api/routines';
import { setVoiceRoutines } from '../../lib/native';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';

// "Hey Siri, start Upper Push in Huddle": Siri is given the routines of the person on screen, and the
// one it asks for goes through the same start as a tap. useRoutineStart is the real one.

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: () => ({ session: null }) }));
vi.mock('../../api/routines', () => ({ listRoutines: vi.fn() }));
let ask; // Siri asking for a routine
vi.mock('../../lib/native', async (importOriginal) => ({
  ...(await importOriginal()),
  setVoiceRoutines: vi.fn(),
  listenForVoiceStarts: (onStart) => {
    ask = onStart;
    return () => {};
  },
}));
const ui = { openConfirm: vi.fn(), showToast: vi.fn(), clearRestTimer: vi.fn() };
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));
let timedPlay;
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => timedPlay }));

const PUSH = { id: 5, name: 'Upper Push', exercises: [{ exerciseId: 12 }, { exerciseId: 13 }] };
const PULL = { id: 6, name: 'Upper Pull', exercises: [{ exerciseId: 14 }] };
const FAMILY = { id: 4, name: 'Family Night', family: true, lastTogether: [], exercises: [{ exerciseId: 11 }] };
const OWNER = {
  account: { id: 42, earlyAccess: ['family_routines'], membersSeeEveryone: true },
  people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Max' }],
  membership: { accountRole: 'OWNER', personId: 7 },
};

let appState;
const where = { pathname: null };
function Where() {
  where.pathname = useLocation().pathname;
  return null;
}
const tree = () => (
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/app/history']}>
      <Routes>
        <Route path="*" element={<><Where /><VoiceStarts /></>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
);
const hold = (personId, routines) => queryClient.setQueryData(queryKeys.routines(personId), routines);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  listRoutines.mockImplementation(() => new Promise(() => {}));
  appState = {
    activePersonId: 7,
    startRoutine: vi.fn(),
    startRoutineTogether: vi.fn(),
    activeRoutinesByPerson: {},
    activeRoutineId: null,
    routineIndex: 0,
    routineLoggedSteps: [],
    setLastLogPath: vi.fn(),
    setRestTimer: vi.fn(),
  };
  timedPlay = { run: null, isPlaying: false, inReview: false, includes: () => false, start: vi.fn(), openPlayer: vi.fn() };
  useAppState.mockImplementation(() => appState);
  useAuth.mockReturnValue(OWNER);
});
// Unmounted first: clearing under a mounted list starts a fetch that outlives the test.
afterEach(() => {
  cleanup();
  queryClient.clear();
});

describe('what Siri is given', () => {
  it("is the routines of the person on screen, and follows a change to them, without fetching", () => {
    hold(7, [PUSH, { ...PULL, routineType: 'TIMED' }]);
    render(tree());
    expect(setVoiceRoutines).toHaveBeenLastCalledWith([
      { id: 5, name: 'Upper Push', detail: 'Self-paced' },
      expect.objectContaining({ id: 6, name: 'Upper Pull' }),
    ]);
    act(() => hold(7, [{ ...PUSH, name: 'Push A' }]));
    expect(setVoiceRoutines).toHaveBeenLastCalledWith([{ id: 5, name: 'Push A', detail: 'Self-paced' }]);
    expect(listRoutines).not.toHaveBeenCalled();
  });

  it("leaves out the routines inside a program, which aren't on the list", () => {
    hold(7, [PUSH, { ...PULL, programId: 3 }]);
    render(tree());
    expect(setVoiceRoutines.mock.lastCall[0].map((r) => r.name)).toEqual(['Upper Push']);
  });

  // Nate, 2026-12-30: "Ok fix them". One routine for a name, the program's, so it counts there.
  it("has their program's next workout first, in place of the routine it was made from", () => {
    const workouts = [{ id: 11, week: 1, routineId: 60, name: 'Upper Pull' }, { id: 12, week: 1, routineId: 61, name: 'Legs' }];
    const program = { id: 3, name: 'Strong Start', timesAround: 1, workouts, mine: { startedAt: '2026-12-20T10:00:00Z', entries: [] } };
    const own = [{ ...PULL, id: 60, programId: 3, listedRoutineId: PULL.id }, { ...PUSH, id: 61, name: 'Legs', programId: 3 }];
    const names = () => setVoiceRoutines.mock.lastCall[0].map((r) => [r.id, r.name]);
    queryClient.setQueryData(queryKeys.programs(7), [program]);
    hold(7, [PUSH, PULL, ...own]);
    render(tree());
    expect(names()).toEqual([[60, 'Upper Pull'], [5, 'Upper Push']]);
    const done = { key: 'a', kind: 'DONE', lap: 1, week: 1, workoutId: 11, happenedAt: '2026-12-21T10:00:00Z' };
    act(() => queryClient.setQueryData(queryKeys.programs(7), [{ ...program, mine: { ...program.mine, entries: [done] } }]));
    expect(names()).toEqual([[61, 'Legs'], [5, 'Upper Push'], [6, 'Upper Pull']]);
  });

  it('keeps what it has while the list has not loaded, but not across a person switch', () => {
    const { rerender } = render(tree());
    expect(setVoiceRoutines).not.toHaveBeenCalled();
    act(() => hold(7, [PUSH]));
    appState = { ...appState, activePersonId: 8 };
    rerender(tree());
    expect(setVoiceRoutines).toHaveBeenLastCalledWith([]);
  });

  it('is nothing for a person this login can only look at', () => {
    useAuth.mockReturnValue({ ...OWNER, membership: { accountRole: 'MEMBER', personId: 8 } });
    hold(7, [PUSH]);
    render(tree());
    expect(setVoiceRoutines).toHaveBeenLastCalledWith([]);
  });
});

describe('a start Siri asks for', () => {
  it('starts it as a tap would, and leaves the tip up', () => {
    hold(7, [PUSH]);
    render(tree());
    act(() => ask('5'));
    expect(appState.startRoutine).toHaveBeenCalledWith(5, { routineName: 'Upper Push', freshWorkout: true });
    expect(where.pathname).toBe('/app/log/exercise/12');
    expect(isSiriTipDismissed()).toBe(false);
  });

  it("asks who's doing a family routine", () => {
    hold(7, [FAMILY]);
    render(tree());
    act(() => ask('4'));
    expect(screen.getByRole('dialog', { name: "Who's doing this?" })).toBeTruthy();
    expect(appState.startRoutine).not.toHaveBeenCalled();
  });

  it('waits for a list that is still loading', async () => {
    render(tree());
    act(() => ask('5'));
    expect(ui.showToast).not.toHaveBeenCalled();
    expect(where.pathname).toBe('/app/history');
    act(() => hold(7, [PUSH]));
    await waitFor(() => expect(appState.startRoutine).toHaveBeenCalledTimes(1));
  });

  it('says so when the routine is gone, and shows the list', () => {
    hold(7, [PULL]);
    render(tree());
    act(() => ask('5'));
    expect(ui.showToast.mock.calls[0][0]).toBe("That routine isn't on Nate's list.");
    expect(where.pathname).toBe('/app/routines');
    expect(appState.startRoutine).not.toHaveBeenCalled();
  });

  it('goes back to a routine already under way instead of starting it over', () => {
    appState = { ...appState, activeRoutineId: 5, routineIndex: 1, routineLoggedSteps: [0], routineRun: { startedAt: new Date().toISOString() } };
    hold(7, [PUSH]);
    render(tree());
    act(() => ask('5'));
    expect(where.pathname).toBe('/app/log/exercise/13');
    expect(appState.startRoutine).not.toHaveBeenCalled();
  });

  it("goes back to a family routine under way too, where a tap would ask who's doing it", () => {
    appState = { ...appState, activeRoutineId: 4, routineLoggedSteps: [0], routineRun: { startedAt: new Date().toISOString() } };
    hold(7, [FAMILY]);
    render(tree());
    act(() => ask('4'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(where.pathname).toBe('/app/log/exercise/11');
  });

  it('opens the player when it is playing that routine', () => {
    timedPlay = { ...timedPlay, run: { routineId: 5, routineName: 'Upper Push' }, isPlaying: true, includes: () => true };
    hold(7, [PUSH]);
    render(tree());
    act(() => ask('5'));
    expect(timedPlay.openPlayer).toHaveBeenCalled();
    expect(ui.openConfirm).not.toHaveBeenCalled();
  });

  it('asks before replacing a different routine partway through', () => {
    appState = {
      ...appState,
      activeRoutineId: 6,
      routineLoggedSteps: [0],
      routineRun: { startedAt: new Date().toISOString() },
      activeRoutinesByPerson: { 7: { routineId: 6, routineName: 'Upper Pull' } },
    };
    hold(7, [PUSH, PULL]);
    render(tree());
    act(() => ask('5'));
    expect(appState.startRoutine).not.toHaveBeenCalled();
    const [, onConfirm, options] = ui.openConfirm.mock.calls[0];
    expect(options.title).toBe('End Upper Pull?');
    act(() => onConfirm());
    expect(appState.startRoutine).toHaveBeenCalledWith(5, expect.anything());
  });

  it('can be asked for the same one twice', () => {
    hold(7, [PUSH]);
    render(tree());
    act(() => ask('5'));
    act(() => ask('5'));
    expect(appState.startRoutine).toHaveBeenCalledTimes(2);
  });
});
