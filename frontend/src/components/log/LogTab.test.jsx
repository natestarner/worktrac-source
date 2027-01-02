import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LogTab from './LogTab';
import { exercisePath } from './searchRoute';
import { renderWithQuery } from '../../test/queryWrapper';
import { setExerciseIdMapping, clearExerciseIdMap } from '../../lib/exerciseIdMap';
import { queryClient as appQueryClient, CREATE_EXERCISE_MUTATION_KEY } from '../../lib/queryClient';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useTags } from '../../hooks/useTags';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useHistory } from '../../hooks/useHistory';
import { useSessionEntries } from '../../hooks/useSessionEntries';
import { endWorkout } from '../../api/sessions';
import { selfPacedCircuits } from '../../test/circuitRoutine';
import { changingHere } from '../../lib/routineSeen';

// LogTab's own job here is placement: the Next Exercise / Finish Routine button lives in
// the routine progress card (rendered by LogTab itself, near the top of the page) rather
// than at the bottom of ExerciseDetail, so it can't get covered by the fixed-position
// RestTimerBar. ExercisePicker/ExerciseDetail/SessionSummary are mocked out since their
// own behavior is covered elsewhere -- this test only exercises LogTab's routine card.
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({
  // useRoutineStart (the routine prompt's Start) reads the household: one person, no early access.
  useAuth: vi.fn(() => ({ account: null, people: [{ id: 7, name: 'Nate' }], membership: null })),
}));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
// The search screen's UIContext pair (LogTab opens and closes it); closed unless a test says so.
const SEARCH_UI = { exerciseSearchOpen: false, setExerciseSearchOpen: vi.fn(), setEndSheet: vi.fn() };
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../hooks/usePersonExercises', () => ({ usePersonExercises: vi.fn() }));
vi.mock('../../hooks/useTags', () => ({ useTags: vi.fn() }));
vi.mock('../../api/exercises', () => ({
  addExercise: vi.fn().mockResolvedValue({ id: 4242 }),
  favoriteExercise: vi.fn().mockResolvedValue({}),
  unfavoriteExercise: vi.fn(),
  updateExercise: vi.fn(),
  listExercises: vi.fn().mockResolvedValue([]),
  listPersonExercises: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));
// No programs unless a test says so.
let mockPrograms = { programs: [], active: null };
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: () => mockPrograms }));
// The live list of family routines to join is a server read with its own tests (useJoinableGroups.test.jsx).
vi.mock('../routines/useJoinableGroups', () => ({ useJoinableGroups: () => new Map() }));
// An owner unless a test says otherwise (a member looking at someone else).
let mockCanWrite = true;
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => mockCanWrite }) }));
// A timed run by someone else on this device takes the bottom bar, so the routine card has its own Next.
let mockTimedRun = null;
vi.mock('../../context/TimedPlayContext', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useTimedPlay: () => ({ ...actual.useTimedPlay(), run: mockTimedRun }) };
});
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: vi.fn() }));
// Its rows have their own tests; here only where it is shown, and what it is told.
vi.mock('./WorkingOutNow', () => ({
  default: ({ logged, onJoin }) => <button onClick={() => onJoin(2)}>{`working-out-now, done ${logged.join() || 'nothing'}`}</button>,
}));
vi.mock('../../hooks/useHistory', () => ({ useHistory: vi.fn() }));
vi.mock('../../hooks/useSessionEntries', () => ({ useSessionEntries: vi.fn() }));
// Explore's routines, for the shelf: none unless a test says so.
let mockGallery = { creator: null, routines: [], loading: false };
vi.mock('../../hooks/useGallery', () => ({ useGallery: () => mockGallery }));
vi.mock('../../api/sessions', () => ({ endWorkout: vi.fn().mockResolvedValue(), editSession: vi.fn() }));
vi.mock('./ExercisePicker', () => ({
  default: ({ onAddExercise, onOpenSearch, onSelectExercise, routines, onStartRoutine, programCard, programRoutine }) => (
    <div>
      exercise-picker
      {programCard && <span>{`program shows routine ${programRoutine?.id}`}</span>}
      {!programCard && programRoutine != null && 'left out with no card for it'}
      {routines?.map((r) => (
        <button key={r.id} onClick={() => onStartRoutine(r)}>{`mock-start ${r.name}`}</button>
      ))}
      {onAddExercise ? <button onClick={() => onAddExercise('Zercher Squat')}>mock-add-own</button> : <p>no adding an exercise</p>}
      <button onClick={onOpenSearch}>mock-open-search</button>
      <button onClick={() => onSelectExercise(1)}>mock-pick-bench</button>
    </div>
  ),
}));
// Exposes onSetLogged as a button, so the routine-step wiring can be driven without the real screen.
vi.mock('./ExerciseDetail', () => ({
  default: ({ exercise, onSetLogged, onBack, swap, routineRun, warmingUp, restsAfterSet }) => (
    <div data-exercise-id={exercise.id} data-step-id={routineRun?.stepId ?? ''} data-warming={warmingUp || undefined}>
      exercise-detail
      {swap && <button onClick={swap.onOpen}>mock-swap</button>}
      {swap?.insteadOf && <p>{`instead of ${swap.insteadOf}`}</p>}
      <p>{restsAfterSet ? 'rest after this set' : 'no rest after this set'}</p>
      <button onClick={() => onSetLogged({ tempId: 'optimistic-1', exerciseId: exercise.id })}>mock-log-set</button>
      <button onClick={onBack}>mock-deleted</button>
    </div>
  ),
}));
// Renders the entries LogTab hands it (rather than a static placeholder) so a test can verify
// LogTab's own wiring -- the merge/offline logic itself is useSessionEntries' own test's job.
vi.mock('./SessionSummary', () => ({
  default: ({ entries, onChanged }) => (
    <div>
      session-summary
      <button onClick={() => onChanged(1)}>mock-remove-bench</button>
      {entries.map((entry) => (
        <div key={entry.exerciseId}>{entry.exerciseName}: {entry.sets.length} set(s)</div>
      ))}
    </div>
  ),
}));

// Which exercise is open is the route (/app/log/exercise/<id>), so a test with one open starts on
// its path. `selectedExerciseId` on the mocked app state below is only these tests' shorthand for
// that starting path; LogTab itself never reads it. `routed` reports where the router is.
const routed = { pathname: null, navigate: null, state: null };
function RouteProbe() {
  const location = useLocation();
  routed.pathname = location.pathname;
  routed.state = location.state;
  routed.navigate = useNavigate();
  return null;
}
function LogRoutes({ entries }) {
  // One element for every Log route, as App.jsx renders: moving between them keeps LogTab mounted.
  const element = (
    <>
      <LogTab />
      <RouteProbe />
    </>
  );
  return (
    <MemoryRouter initialEntries={entries}>
      <Routes>
        <Route path="/app/log" element={element} />
        <Route path="/app/log/search" element={element} />
        <Route path="/app/log/exercise/:exerciseId" element={element} />
        <Route path="/app/history" element={<RouteProbe />} />
      </Routes>
    </MemoryRouter>
  );
}
// Where the mocked app state says to start: on its exercise's route, or the Log page.
function logRoutesFor() {
  // The mock's current value, read as a plain function: outside a component this is not a hook call.
  const id = vi.mocked(useAppState)()?.selectedExerciseId;
  return <LogRoutes entries={[id != null ? exercisePath(id) : '/app/log']} />;
}

const routine = {
  id: 9,
  name: 'Push Day',
  exercises: [
    { exerciseId: 1, exerciseName: 'Bench Press' },
    { exerciseId: 2, exerciseName: 'Overhead Press' },
  ],
};

function baseAppState(overrides = {}) {
  return {
    activePersonId: 7,
    selectedExerciseId: null,
    activeRoutineId: routine.id,
    routineIndex: 0,
    routineLoggedSteps: [],
    editingSession: null,
    setLastLogPath: vi.fn(),
    startRoutine: vi.fn(),
    jumpToRoutineIndex: vi.fn(),
    nextExerciseInRoutine: vi.fn(),
    endRoutine: vi.fn(),
    recordRoutineStepLogged: vi.fn(),
    forgetRoutineStepsLogged: vi.fn(),
    forgetRoutineSet: vi.fn(),
    doneEditingSession: vi.fn(),
    updateEditingSession: vi.fn(),
    // Passed down to SessionSummary's onChanged: removing an entry lowers that exercise's
    // session-volume record, so the latch holding the last celebrated value has to be re-armed.
    clearVolumePrCelebrated: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  mockGallery = { creator: null, routines: [], loading: false };
  mockTimedRun = null;
});

describe('LogTab routine nav button placement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ ...SEARCH_UI, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }, { id: 2, name: 'Overhead Press' }], loading: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, isFetching: false, fetchedAfterMount: true }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([]);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // The nav button used to be gated on `selectedExercise` -- a condition inherited from when it
  // lived inside ExerciseDetail, which only renders WITH an exercise open. Backing out to the
  // picker mid-routine therefore hid the only way to advance the routine, leaving the card with
  // a position readout and no controls but the pills.
  it('shows the routine nav button on the exercise picker too, before an exercise is selected', () => {
    const appState = baseAppState({ selectedExerciseId: null, routineIndex: 0 });
    useAppState.mockReturnValue(appState);
    mockTimedRun = { key: 'someone-else' };
    render(logRoutesFor());

    expect(screen.getByText('exercise-picker')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next exercise' }));
    expect(appState.nextExerciseInRoutine).toHaveBeenCalledWith(1);
    // From the picker it opens the step's exercise.
    expect(routed.pathname).toBe('/app/log/exercise/2');
  });

  // Today's routine and an old day must not mix: a set added to that day is not one of its steps.
  it('puts the running routine away while a past workout is being edited, and offers no other', () => {
    useAppState.mockReturnValue(
      baseAppState({ editingSession: { id: 9, startedAt: '2026-06-10T18:00:00Z', endedAt: null } }),
    );
    render(logRoutesFor());
    expect(screen.queryByRole('button', { name: 'End routine' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^mock-start/ })).not.toBeInTheDocument();
  });

  // test-2.6, PRG-F5: fixing a set from a program's finished workout ended on all of History, with no way back to it.
  it('Done goes back to the day the edit was opened on, with the way back to where that was opened from', () => {
    const from = { dateRange: { from: '2026-06-10', to: '2026-06-10' }, backTo: 'Strong Start', backPath: '/app/routines/program/3' };
    const finish = (over) => {
      useAppState.mockReturnValue(
        baseAppState({ editingSession: { id: 9, startedAt: '2026-06-10T12:00:00Z', endedAt: '2026-06-10T13:00:00Z' }, doneEditingSession: vi.fn(), ...over }),
      );
      const { unmount } = renderWithQuery(logRoutesFor());
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      unmount();
      return routed.state;
    };
    expect(finish({ editingFrom: from }).historyPlace).toMatchObject({ backTo: from.backTo, backPath: from.backPath, filter: { dateRange: from.dateRange }, edited: true, sessionId: null });
    // Moved to another day: the way back stays, the day it was on doesn't.
    expect(finish({ editingFrom: { ...from, dateRange: { from: '2026-06-01', to: '2026-06-01' } } }).historyPlace).toMatchObject({
      filter: { dateRange: null }, backTo: 'Strong Start', sessionId: 9,
    });
    expect(finish({ editingFrom: null })).toEqual({ historyRevealSessionId: 9 });
  });

  // Duet, 2027-01-02: a trainer's new weight stood in the boxes unsaid, and Log set saved a set nobody lifted.
  describe('a routine changed by somebody else after it was started', () => {
    const SAYS = 'This routine was just changed. Check the numbers before you log.';
    let run = 0;
    const aims = (targetWeight) => ({ ...routine, exercises: routine.exercises.map((e, i) => (i === 0 ? { ...e, targetWeight, targetUnit: 'lb', targetReps: 5 } : e)) });
    const shown = (held) => useRoutines.mockReturnValue(routinesAnswer({ routines: [held], loading: false, isFetching: false, fetchedAfterMount: true }));
    const on = (over = {}) => useAppState.mockReturnValue(baseAppState({ activeRoutineId: routine.id, routineRun: { key: `run-${run}` }, routineLoggedSteps: [], routineSets: [], ...over }));
    beforeEach(() => { run += 1; });

    it('is said until the first set is logged, and also after a look at another tab', () => {
      shown(aims(155));
      on();
      const { rerender, unmount } = render(logRoutesFor());
      expect(screen.queryByText(SAYS)).toBeNull();
      shown(aims(165));
      rerender(logRoutesFor());
      expect(screen.getByRole('status')).toHaveTextContent(SAYS);
      unmount();
      const again = render(logRoutesFor());
      expect(screen.getByText(SAYS)).toBeInTheDocument();
      on({ routineSets: [{ id: 1, stepId: 10, exerciseId: 1 }] });
      again.rerender(logRoutesFor());
      expect(screen.queryByText(SAYS)).toBeNull();
    });

    it('is not said of a change made here, nor of a run that began with it', () => {
      shown(aims(155));
      on();
      const { rerender } = render(logRoutesFor());
      changingHere();
      shown(aims(165));
      rerender(logRoutesFor());
      expect(screen.queryByText(SAYS)).toBeNull();
      shown(aims(175));
      rerender(logRoutesFor());
      expect(screen.getByText(SAYS)).toBeInTheDocument();
      on({ routineRun: { key: 'another-run' } });
      rerender(logRoutesFor());
      expect(screen.queryByText(SAYS)).toBeNull();
    });

    it('waits for the program it was started from, whose week has numbers of its own', () => {
      const slot = { programId: 3, lap: 1, week: 1, workoutId: 11 };
      const program = (targetWeight) => ({ id: 3, name: 'Plan', timesAround: 1, mine: null, workouts: [{ id: 11, week: 1, routineId: routine.id, name: 'x', targets: [{ stepId: 10, targetWeight, targetUnit: 'lb', targetReps: 3 }] }] });
      const held = { ...aims(155), exercises: aims(155).exercises.map((e, i) => ({ ...e, id: 10 + i })) };
      const was = mockPrograms;
      shown(held);
      on({ routineRun: { key: `run-${run}`, program: slot } });
      mockPrograms = { ...was, programs: undefined };
      const { rerender } = render(logRoutesFor());
      mockPrograms = { ...was, programs: [program(200)] };
      rerender(logRoutesFor());
      expect(screen.queryByText(SAYS)).toBeNull();
      mockPrograms = { ...was, programs: [program(210)] };
      rerender(logRoutesFor());
      expect(screen.getByText(SAYS)).toBeInTheDocument();
      mockPrograms = was;
    });
  });

  it('rests in a superset only once it has come around, after its last exercise', () => {
    const superset = selfPacedCircuits(); // Bench and Row, three rounds
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench' }, { id: 2, name: 'Row' }], loading: false });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [superset], loading: false, isFetching: false, fetchedAfterMount: true }));
    useAppState.mockReturnValue(baseAppState({ activeRoutineId: superset.id, selectedExerciseId: 1 }));
    const { unmount } = render(logRoutesFor());
    expect(screen.getByText('no rest after this set')).toBeInTheDocument();
    unmount();

    useAppState.mockReturnValue(baseAppState({ activeRoutineId: superset.id, selectedExerciseId: 2, routineIndex: 1, routineLoggedSteps: [0] }));
    render(logRoutesFor());
    expect(screen.getByText('rest after this set')).toBeInTheDocument();
  });

  describe('Swap', () => {
    const KNEE = { exerciseId: 3, exerciseName: 'Incline Press', trackingType: 'strength' };
    const withIds = {
      ...routine,
      exercises: [
        { id: 31, ...routine.exercises[0], alternatives: [{ ...KNEE, note: null }] },
        { id: 32, ...routine.exercises[1], alternatives: [] },
      ],
    };
    const at = (id, over) =>
      baseAppState({ selectedExerciseId: id, swapRoutineStep: vi.fn(), routineRun: { key: 'r', startedAt: '2026-12-26T10:00:00Z' }, routineSets: [], ...over });
    beforeEach(() => {
      useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }, { id: 2, name: 'Overhead Press' }, { id: 3, name: 'Incline Press' }], loading: false });
      useRoutines.mockReturnValue(routinesAnswer({ routines: [withIds], loading: false, isFetching: false, fetchedAfterMount: true }));
    });

    // Nate, 2026-12-28: what is logged at a step in the warm-up is saved as a warm-up, an alternative too.
    it('warms up at the steps in the warm-up, and nowhere else', () => {
      const [first, second] = withIds.exercises;
      useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...withIds, exercises: [{ ...first, section: 'warmup' }, second] }], loading: false, isFetching: false, fetchedAfterMount: true }));
      const warms = (id, over) => {
        useAppState.mockReturnValue(at(id, over));
        const { container, unmount } = renderWithQuery(logRoutesFor());
        const here = container.querySelector('[data-warming]') != null;
        unmount();
        return here;
      };
      expect(warms(1)).toBe(true);
      expect(warms(3)).toBe(true);
      expect(warms(2, { routineIndex: 1 })).toBe(false);
      expect(warms(2)).toBe(false); // opened from the list
    });

    it('swaps the step for today and moves to the new exercise, in place', () => {
      const state = at(1);
      useAppState.mockReturnValue(state);
      renderWithQuery(logRoutesFor());
      fireEvent.click(screen.getByText('mock-swap'));
      fireEvent.click(screen.getByRole('button', { name: /^Incline Press/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(state.swapRoutineStep).toHaveBeenCalledWith(0, KNEE);
      expect(routed.pathname).toBe('/app/log/exercise/3');
    });

    it('runs the step on the exercise swapped to', () => {
      const state = at(3, { routineSwaps: { 0: KNEE } });
      useAppState.mockReturnValue(state);
      renderWithQuery(logRoutesFor());
      expect(screen.getByText('instead of Bench Press')).toBeInTheDocument();
      expect(within(screen.getByTestId('routine-pills')).getByRole('button', { name: /^Incline Press/ })).toBeInTheDocument();
      fireEvent.click(screen.getByText('mock-log-set'));
      expect(state.recordRoutineStepLogged).toHaveBeenCalledWith(0, { id: 'optimistic-1', stepId: 31, exerciseId: 3 });
    });

    describe('made on the Watch', () => {
      const swappedThere = (id, over) =>
        at(id, { routineSwaps: { 0: KNEE }, routineMovedFrom: { key: 'r', index: 0, path: '/app/log/exercise/1', exerciseId: 1 }, ...over });

      it('opens the new exercise here', () => {
        useAppState.mockReturnValue(swappedThere(1));
        renderWithQuery(logRoutesFor());
        expect(routed.pathname).toBe('/app/log/exercise/3');
      });

      it('leaves a set being entered alone, which counts at the step and swaps nothing back', () => {
        const state = swappedThere(1, { draftSource: 'user', draftExerciseId: 1 });
        useAppState.mockReturnValue(state);
        const { container } = renderWithQuery(logRoutesFor());
        expect(routed.pathname).toBe('/app/log/exercise/1');
        expect(container.querySelector('[data-step-id="31"]')).not.toBeNull();
        fireEvent.click(screen.getByText('mock-log-set'));
        expect(state.swapRoutineStep).not.toHaveBeenCalled();
        expect(state.recordRoutineStepLogged).toHaveBeenCalledWith(0, { id: 'optimistic-1', stepId: 31, exerciseId: 1 });
      });

      it('leaves another exercise opened here alone', () => {
        useAppState.mockReturnValue(swappedThere(2, { routineMovedFrom: { key: 'r', index: 0, path: '/app/log/exercise/2', exerciseId: 1 } }));
        renderWithQuery(logRoutesFor());
        expect(routed.pathname).toBe('/app/log/exercise/2');
      });
    });

    it('counts an alternative opened from the exercise list for the step once a set is logged', () => {
      const state = at(3);
      useAppState.mockReturnValue(state);
      const { container } = renderWithQuery(logRoutesFor());
      expect(container.querySelector('[data-step-id="31"]')).not.toBeNull();
      expect(state.swapRoutineStep).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('mock-log-set'));
      expect(state.swapRoutineStep).toHaveBeenCalledWith(0, KNEE);
      expect(state.recordRoutineStepLogged).toHaveBeenCalledWith(0, { id: 'optimistic-1', stepId: 31, exerciseId: 3 });
    });

    it('leaves a step that is already done alone', () => {
      const state = at(3, { routineLoggedSteps: [0] });
      useAppState.mockReturnValue(state);
      renderWithQuery(logRoutesFor());
      expect(screen.queryByText('mock-swap')).toBeNull();
      fireEvent.click(screen.getByText('mock-log-set'));
      expect(state.recordRoutineStepLogged).not.toHaveBeenCalled();
    });

    it('takes only the removed exercise’s sets off a step done with two', () => {
      const routineSets = [{ id: 'a', stepId: 31, exerciseId: 1 }, { id: 'b', stepId: 31, exerciseId: 3 }];
      const state = at(null, { routineSwaps: { 0: KNEE }, routineSets, routineLoggedSteps: [0] });
      useAppState.mockReturnValue(state);
      useLiveSession.mockReturnValue({ session: { id: 5, startedAt: '2026-12-26T10:00:00Z' }, refetch: vi.fn() });
      renderWithQuery(logRoutesFor());
      fireEvent.click(screen.getByText('mock-remove-bench'));
      expect(state.forgetRoutineSet).toHaveBeenCalledTimes(1);
      expect(state.forgetRoutineSet).toHaveBeenCalledWith('a', 0);
      expect(state.forgetRoutineStepsLogged).toHaveBeenCalledWith([], []);
    });
  });

  it('shows its own Next while the bar is taken, and advances on click', () => {
    mockTimedRun = { key: 'someone-else' };
    useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 1, routineIndex: 0 }));
    render(logRoutesFor());

    const button = screen.getByRole('button', { name: 'Next exercise' });
    expect(button).toHaveAccessibleDescription('Overhead Press');
    expect(screen.getByText('Push Day')).toBeInTheDocument();

    fireEvent.click(button);
    expect(useAppState.mock.results[0].value.nextExerciseInRoutine).toHaveBeenCalledWith(1);
    // Stepping swaps the exercise in place: Back leaves the routine, not each step.
    expect(routed.pathname).toBe('/app/log/exercise/2');
    act(() => routed.navigate(-1));
    expect(routed.pathname).not.toBe('/app/log/exercise/1');
  });

  it('offers no Next on the last exercise, and End routine until it is done', () => {
    useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 2, routineIndex: 1 }));
    render(logRoutesFor());

    expect(screen.getByRole('button', { name: 'End routine' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next exercise' })).not.toBeInTheDocument();
  });

  // A pill used to turn green purely for being behind the current position, so skipping ahead
  // painted every earlier exercise as complete. Green now means a set was logged at that step.
  describe('routine step completion', () => {
    const benchSet = { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 501, weight: 135, reps: 5, unit: 'lb' }] };
    const pressSet = { exerciseId: 2, exerciseName: 'Overhead Press', sets: [{ id: 502, weight: 95, reps: 5, unit: 'lb' }] };

    it('shows a step skipped ahead of, with nothing logged, as skipped rather than done', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 2, routineIndex: 1 }));
      render(logRoutesFor());

      expect(screen.getByRole('button', { name: 'Bench Press, skipped' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Bench Press, done' })).not.toBeInTheDocument();
    });

    it('shows a step done once a set has been logged at it', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 2, routineIndex: 1, routineLoggedSteps: [0] }));
      useSessionEntries.mockReturnValue([benchSet]);
      render(logRoutesFor());

      expect(screen.getByRole('button', { name: 'Bench Press, done' })).toBeInTheDocument();
    });

    it('keeps a later step done after going back to an earlier one', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 1, routineIndex: 0, routineLoggedSteps: [1] }));
      useSessionEntries.mockReturnValue([pressSet]);
      render(logRoutesFor());

      expect(screen.getByRole('button', { name: 'Overhead Press, done' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Bench Press' })).toHaveAttribute('aria-current', 'step');
    });

    // Finishing ASKS rather than ending on the spot: the routine's question (EndWorkoutSheet in
    // its routine form, which SessionBar renders), carrying the same status the pills show. Nothing
    // ends, and the person stays where they are, until they answer it.
    it('asks how to finish when every step ahead is done, saying what was skipped', () => {
      const appState = baseAppState({ selectedExerciseId: 1, routineIndex: 0, routineLoggedSteps: [1] });
      useAppState.mockReturnValue(appState);
      useSessionEntries.mockReturnValue([pressSet]);
      const setEndSheet = vi.fn();
      useUI.mockReturnValue({ ...SEARCH_UI, setEndSheet });
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'End routine' }));

      expect(setEndSheet).toHaveBeenCalledWith({
        personId: appState.activePersonId,
        ended: false,
        routine: { name: 'Push Day', status: '1 of 2 done', skipped: [1], hadSets: true, finished: false },
      });
      expect(appState.nextExerciseInRoutine).not.toHaveBeenCalled();
      expect(appState.endRoutine).not.toHaveBeenCalled();
      expect(routed.pathname).toBe('/app/log/exercise/1');
    });

    it('says only how many were done when every step was', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 2, routineIndex: 1, routineLoggedSteps: [0, 1] }));
      useSessionEntries.mockReturnValue([benchSet, pressSet]);
      const setEndSheet = vi.fn();
      useUI.mockReturnValue({ ...SEARCH_UI, setEndSheet });
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'Finish routine' }));

      expect(setEndSheet).toHaveBeenCalledWith(
        expect.objectContaining({ routine: { name: 'Push Day', status: '2 of 2 done', skipped: [], hadSets: true, finished: true } }),
      );
    });

    it("records the current step when a set is logged for the current step's exercise", () => {
      const appState = baseAppState({ selectedExerciseId: 2, routineIndex: 1 });
      useAppState.mockReturnValue(appState);
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'mock-log-set' }));

      expect(appState.recordRoutineStepLogged.mock.calls[0][0]).toBe(1);
    });

    // Removing an exercise from "This workout" says it wasn't done. Every position of that
    // exercise is forgotten -- by index, since the routine could repeat it.
    it('forgets the routine steps of an exercise removed from the session', () => {
      const appState = baseAppState({ selectedExerciseId: null, routineIndex: 1, routineLoggedSteps: [0] });
      useAppState.mockReturnValue(appState);
      useLiveSession.mockReturnValue({ session: { id: 55, startedAt: '2026-07-15T12:00:00Z' }, refetch: vi.fn() });
      useSessionEntries.mockReturnValue([benchSet]);
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'mock-remove-bench' }));

      expect(appState.forgetRoutineStepsLogged.mock.calls[0][0]).toEqual([0]);
    });

    it('counts a set logged off-script at its own exercise’s step, never at the current one', () => {
      // On step 1 (Bench Press), but Overhead Press was opened from the picker.
      const appState = baseAppState({ selectedExerciseId: 2, routineIndex: 0 });
      useAppState.mockReturnValue(appState);
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'mock-log-set' }));

      expect(appState.recordRoutineStepLogged).toHaveBeenCalledTimes(1);
      expect(appState.recordRoutineStepLogged.mock.calls[0][0]).toBe(1);
    });

    describe('when Next is tapped on the Watch', () => {
      const targeted = { ...routine, exercises: routine.exercises.map((e, i) => ({ ...e, id: 31 + i, targetSetCount: 3 })) };
      const RUN = { key: 'r', startedAt: '2026-12-28T12:00:00Z' };
      const moved = (over = {}) =>
        baseAppState({
          selectedExerciseId: 1, routineIndex: 1, routineSets: [], routineRun: RUN,
          routineMovedFrom: { key: 'r', index: 0, path: '/app/log/exercise/1' }, ...over,
        });
      const open = (state) => {
        useRoutines.mockReturnValue(routinesAnswer({ routines: [targeted], loading: false, isFetching: false, fetchedAfterMount: true }));
        useAppState.mockReturnValue(state);
        return render(logRoutesFor());
      };

      it('opens the exercise the routine moved to', () => {
        const state = moved();
        open(state);
        expect(routed.pathname).toBe('/app/log/exercise/2');
        expect(state.jumpToRoutineIndex).toHaveBeenCalledWith(1);
      });

      it('stays while numbers are typed, and the set still counts where it was done', () => {
        const state = moved({ draftSource: 'user', draftExerciseId: 1 });
        const { container, rerender } = open(state);
        expect(routed.pathname).toBe('/app/log/exercise/1');
        expect(container.querySelector('[data-step-id]').dataset.stepId).toBe('31');
        fireEvent.click(screen.getByText('mock-log-set'));
        expect(state.recordRoutineStepLogged).toHaveBeenCalledWith(0, { id: 'optimistic-1', stepId: 31, exerciseId: 1 });

        // Logged: it doesn't jump then, only at the next move.
        const logged = { ...state, draftSource: 'prefill' };
        useAppState.mockReturnValue(logged);
        rerender(logRoutesFor());
        expect(routed.pathname).toBe('/app/log/exercise/1');
      });

      it('stays while a hold runs or a sheet is open', () => {
        open(moved({ holdStartedAt: 1 })).unmount();
        expect(routed.pathname).toBe('/app/log/exercise/1');
        const sheet = document.body.appendChild(document.createElement('div'));
        sheet.setAttribute('aria-modal', 'true');
        try {
          open(moved());
          expect(routed.pathname).toBe('/app/log/exercise/1');
        } finally {
          sheet.remove();
        }
      });

      it('leaves another exercise opened here alone, and counts its sets as before', () => {
        // Overhead Press was open when the Watch moved on; Bench Press opened from the list since.
        const state = moved({ routineMovedFrom: { key: 'r', index: 0, path: '/app/log/exercise/2' } });
        open(state);
        expect(routed.pathname).toBe('/app/log/exercise/1');
        fireEvent.click(screen.getByText('mock-log-set'));
        expect(state.recordRoutineStepLogged).not.toHaveBeenCalled();
      });

      it('has nothing to do with a run since ended', () => {
        open(moved({ routineRun: { ...RUN, key: 'next' } }));
        expect(routed.pathname).toBe('/app/log/exercise/1');
      });
    });

    // Nate, 2026-12-26: "Yes, fresh". Done earlier in the same workout, by hand or in another routine.
    it('starts fresh: an exercise already in the workout is not a step done', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: null, routineRun: { key: 'r', startedAt: '2026-07-15T12:30:00Z' } }));
      useLiveSession.mockReturnValue({ session: { id: 55, startedAt: '2026-07-15T12:00:00Z' }, refetch: vi.fn() });
      useSessionEntries.mockReturnValue([benchSet]);
      render(logRoutesFor());

      expect(within(screen.getByTestId('routine-pills')).queryByRole('button', { name: /, done$/ })).toBeNull();
    });
  });

  // Ending a routine early. Before this button the only exit was "Finish routine", which showed
  // solely on the LAST step -- so bailing out at step 1 of 8 meant scrubbing the pill strip to
  // the end and tapping in, or stepping through every remaining exercise.
  // Ending both later shows the workout's card after the routine's end sheet only when the workout held
  // more than the routine, which is decided here, at Start (EndWorkoutSheet).
  it('starts a routine from the Log page saying whether a workout was already under way', () => {
    const appState = baseAppState({ activeRoutineId: null });
    useAppState.mockReturnValue(appState);
    useLiveSession.mockReturnValue({ session: { id: 55, startedAt: '2026-07-22T15:00:00Z' }, refetch: vi.fn() });
    const { unmount } = render(logRoutesFor());
    fireEvent.click(screen.getByRole('button', { name: 'mock-start Push Day' }));
    expect(appState.startRoutine).toHaveBeenLastCalledWith(9, { routineName: 'Push Day', freshWorkout: false });
    unmount();

    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    render(logRoutesFor());
    fireEvent.click(screen.getByRole('button', { name: 'mock-start Push Day' }));
    expect(appState.startRoutine).toHaveBeenLastCalledWith(9, { routineName: 'Push Day', freshWorkout: true });
  });

  it('offers no routine to start for a person this login may only look at', () => {
    useAppState.mockReturnValue(baseAppState({ activeRoutineId: null }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    mockCanWrite = false;
    try {
      render(logRoutesFor());
      expect(screen.queryByRole('button', { name: 'mock-start Push Day' })).toBeNull();
      expect(screen.getByText('no adding an exercise')).toBeInTheDocument();
    } finally {
      mockCanWrite = true;
    }
  });

  describe('ending a routine early', () => {
    // The same question as finishing (Nate, 2026-12-03): one dialog, the same three answers.
    // Ending happens only once it is answered -- that is SessionBar's and the sheet's to test.
    it('offers "End routine" on the exercise screen, which asks the routine question', () => {
      const appState = baseAppState({ selectedExerciseId: 1, routineIndex: 0 });
      useAppState.mockReturnValue(appState);
      const setEndSheet = vi.fn();
      useUI.mockReturnValue({ ...SEARCH_UI, setEndSheet });
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'End routine' }));

      expect(setEndSheet).toHaveBeenCalledWith({
        personId: appState.activePersonId,
        ended: false,
        routine: { name: 'Push Day', status: '0 of 2 done', skipped: [], hadSets: false, finished: false },
      });
      expect(appState.endRoutine).not.toHaveBeenCalled();
    });

    // The whole point of the placement: the routine card renders above BOTH the picker and the
    // exercise screen, so the exit is reachable from either without first opening an exercise.
    it('offers "End routine" on the picker too, with no exercise selected', () => {
      const appState = baseAppState({ selectedExerciseId: null, routineIndex: 0 });
      useAppState.mockReturnValue(appState);
      const setEndSheet = vi.fn();
      useUI.mockReturnValue({ ...SEARCH_UI, setEndSheet });
      render(logRoutesFor());

      expect(screen.getByText('exercise-picker')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'End routine' }));

      expect(setEndSheet).toHaveBeenCalledWith(expect.objectContaining({ routine: expect.any(Object) }));
    });

    // Reachable from the FIRST step, not just the last -- this is the gap the button exists to
    // close, so assert it at a position where "Finish routine" is nowhere on screen.
    it('is available mid-routine, where "Finish routine" is not', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 1, routineIndex: 0 }));
      render(logRoutesFor());

      expect(screen.getByRole('button', { name: 'End routine' })).toBeInTheDocument();
      expect(screen.queryByText('Finish routine')).not.toBeInTheDocument();
    });

    // Ending the ROUTINE is not ending the WORKOUT: the session stays live (no endWorkout call;
    // the question's "End routine only" keeps it so), so the person can keep logging off-script. The reverse direction --
    // ending the workout also ends the routine -- is covered separately below.
    it('leaves the live workout session running', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 1, routineIndex: 0 }));
      useLiveSession.mockReturnValue({ session: { id: 55, startedAt: '2026-07-15T12:00:00Z' }, refetch: vi.fn() });
      render(logRoutesFor());

      fireEvent.click(screen.getByRole('button', { name: 'End routine' }));

      expect(endWorkout).not.toHaveBeenCalled();
      // That the session stays VISIBLE is SessionBar's assertion now -- LogTab no longer paints
      // any session chrome of its own, so the absence of an End workout control here is the
      // positive check that the banner really did move rather than being duplicated.
      expect(screen.queryByRole('button', { name: 'End workout' })).not.toBeInTheDocument();
    });

    // The routine card is what carries the button, so it must not linger once the routine is
    // over -- and there is no second exit to leave behind.
    it('is absent once no routine is active', () => {
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 1, activeRoutineId: null }));
      render(logRoutesFor());

      expect(screen.queryByRole('button', { name: 'End routine' })).not.toBeInTheDocument();
    });
  });

  // Regression test: `routinesLoading`/`isFetching` both read as "settled" (false) in states where
  // `routines` is NOT yet trustworthy -- e.g. right after a reload, before `activePersonId` itself
  // has resolved, the query is `enabled: false` (neither loading nor fetching), so `routines`
  // defaults to `[]`, indistinguishable from "genuinely empty and settled". Reproduced live
  // against the lower environment (higher latency widened the window enough to hit consistently;
  // local dev's near-zero latency never saw it).
  it('does not end the routine before the routines query has ever completed a real fetch, even if routines reads empty', () => {
    const appState = baseAppState({ selectedExerciseId: 1, routineIndex: 0 });
    useAppState.mockReturnValue(appState);
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, fetchedAfterMount: false }));

    render(logRoutesFor());

    expect(appState.endRoutine).not.toHaveBeenCalled();
  });

  // The gate that `dataUpdatedAt` could not provide, and the reason this moved to
  // `isFetchedAfterMount`. The persister is throttled (at most once/second), so a reload shortly
  // after creating a routine restores a snapshot that PREDATES it -- and a restored entry carries
  // the `dataUpdatedAt` it had on disk, so it reports itself freshly fetched. The old gate read
  // that as "trustworthy" and ended a live routine on every reload; it only ever passed because
  // AppShell's cache warm happened to have set `isFetching` first (see LogTab's own comment and
  // docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md).
  it('does not end the routine from a RESTORED list that has not been confirmed over the network', () => {
    const appState = baseAppState({ selectedExerciseId: 1, routineIndex: 0 });
    useAppState.mockReturnValue(appState);
    // Exactly what a hydrated entry looks like: present, settled, nothing in flight -- and never
    // fetched by this observer.
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, fetchedAfterMount: false }));

    render(logRoutesFor());

    expect(appState.endRoutine).not.toHaveBeenCalled();
  });

  // A second, narrower race: the real list is still being fetched in the background, so whatever is
  // on hand right now is about to be superseded.
  it('does not end the routine while the routines query is still fetching in the background', () => {
    const appState = baseAppState({ selectedExerciseId: 1, routineIndex: 0 });
    useAppState.mockReturnValue(appState);
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: true, fetchedAfterMount: true }));

    render(logRoutesFor());

    expect(appState.endRoutine).not.toHaveBeenCalled();
  });

  // Once a real fetch has completed since mount and nothing is still in flight, and the routine
  // genuinely isn't in the (now confirmed) list, the cleanup must still fire -- this isn't gated on
  // either signal staying "not ready" forever, only on the transient windows above.
  it('still ends the routine once a real fetch has completed and it is genuinely gone', () => {
    const appState = baseAppState({ selectedExerciseId: 1, routineIndex: 0 });
    useAppState.mockReturnValue(appState);
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, fetchedAfterMount: true }));

    render(logRoutesFor());

    expect(appState.endRoutine).toHaveBeenCalled();
  });

  // Previously SessionSummary was gated on a truthy SERVER session id, so it stayed entirely
  // absent for a provisional (offline, id: null) live session -- even once useSessionEntries
  // (mocked here; its own merge logic is covered by useSessionEntries.test.jsx) has entries to
  // show. LogTab must render it for any active session, provisional included.
  it('shows SessionSummary (with entries) for a provisional (id: null) live session, not just the banner', () => {
    useAppState.mockReturnValue(baseAppState({ selectedExerciseId: null }));
    useLiveSession.mockReturnValue({ session: { id: null, startedAt: '2026-07-22T09:00:00Z' }, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([
      { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 'optimistic-a', weight: 135, reps: 5, unit: 'lb', optimistic: true }] },
    ]);
    render(logRoutesFor());

    expect(screen.getByText('session-summary')).toBeInTheDocument();
    expect(screen.getByText('Bench Press: 1 set(s)')).toBeInTheDocument();
  });
});

// "← Log" and "Progress & history →" are how you leave the exercise screen, so they lead it
// -- above the routine card when a routine is running, not inside ExerciseDetail below it.
describe('LogTab exercise-screen links', () => {
  const precedes = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  // Renders what the exercise's page would receive, so the hand-off can be asserted without the real one.
  function PageProbe() {
    const { pathname, state } = useLocation();
    return <div>page-probe {JSON.stringify({ pathname, state })}</div>;
  }
  function renderAt(appState) {
    useAppState.mockReturnValue(appState);
    const element = <LogTab />;
    render(
      <MemoryRouter initialEntries={[appState.selectedExerciseId != null ? exercisePath(appState.selectedExerciseId) : '/app/log']}>
        <Routes>
          <Route path="/app/log" element={element} />
          <Route path="/app/log/exercise/:exerciseId" element={element} />
          <Route path="/app/trends/exercise/:exerciseId" element={<PageProbe />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ ...SEARCH_UI, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }, { id: 2, name: 'Overhead Press' }], loading: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, isFetching: false, fetchedAfterMount: true }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([]);
  });

  it('puts both links above the routine card while a routine is running', () => {
    renderAt(baseAppState({ selectedExerciseId: 1, routineIndex: 0 }));

    const back = screen.getByRole('button', { name: '← Log' });
    expect(precedes(back, screen.getByText('Push Day'))).toBe(true);
    expect(precedes(back, screen.getByText('exercise-detail'))).toBe(true);
  });

  it('puts them directly above the exercise screen with no routine running', () => {
    renderAt(baseAppState({ selectedExerciseId: 1, activeRoutineId: null }));

    expect(screen.queryByText('Push Day')).not.toBeInTheDocument();
    expect(precedes(screen.getByRole('button', { name: '← Log' }), screen.getByText('exercise-detail'))).toBe(true);
  });

  it('shares one row, one recipe and one size between the two links', () => {
    renderAt(baseAppState({ selectedExerciseId: 1, activeRoutineId: null }));

    const back = screen.getByRole('button', { name: '← Log' });
    const progress = screen.getByRole('button', { name: 'Progress & history for Bench Press' });
    expect(progress.parentElement).toBe(back.parentElement);
    expect(back).toHaveClass('nav-link');
    expect(progress).toHaveClass('nav-link');
    // The short visible label is what keeps both on one line at 320px; the accessible name above
    // still contains it.
    expect(progress).toHaveTextContent(/^Progress & history →$/);
  });

  // Nate, 2026-12-29: "we can just take them right to that".
  it('opens the exercise’s own page, with a way back', () => {
    const appState = baseAppState({ selectedExerciseId: 1, activeRoutineId: null });
    renderAt(appState);

    fireEvent.click(screen.getByRole('button', { name: 'Progress & history for Bench Press' }));
    expect(screen.getByText(/page-probe/)).toHaveTextContent(JSON.stringify({ pathname: '/app/trends/exercise/1', state: { from: 'log' } }));
  });

  it('is not there for an exercise never done, until its first set', () => {
    const entry = (exerciseId) => ({ exerciseId, exerciseName: 'x', sets: [{ id: 9, weight: 50, reps: 8, unit: 'lb' }] });
    const link = () => screen.queryByRole('button', { name: /^Progress & history/ });
    const open = () => renderAt(baseAppState({ selectedExerciseId: 1, activeRoutineId: null }));
    useHistory.mockReturnValue({ history: [{ id: 4, entries: [entry(2)] }], held: true, loading: false, refetch: vi.fn() });
    open();
    expect(link()).toBeNull();
    cleanup();
    useSessionEntries.mockReturnValue([entry(1)]);
    open();
    expect(link()).toBeInTheDocument();
    cleanup();
    useSessionEntries.mockReturnValue([]);
    useHistory.mockReturnValue({ history: [{ id: 4, entries: [entry(1)] }], held: true, loading: false, refetch: vi.fn() });
    open();
    expect(link()).toBeInTheDocument();
    cleanup();
    // No History on this device: nobody knows, and the page says so.
    useHistory.mockReturnValue({ history: [], held: false, loading: true, refetch: vi.fn() });
    open();
    expect(link()).toBeInTheDocument();
  });

  it('shows neither link on the picker', () => {
    renderAt(baseAppState({ selectedExerciseId: null }));

    expect(screen.getByText('exercise-picker')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '← Log' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Progress & history/ })).not.toBeInTheDocument();
  });
});

describe('LogTab "create a routine" banner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useAppState.mockReturnValue(baseAppState({ selectedExerciseId: null, activeRoutineId: null }));
    useUI.mockReturnValue({ ...SEARCH_UI, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], loading: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([]);
  });

  const bannerText = 'For faster exercise logging,';

  it('shows the banner when the person has no routines', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false }));
    render(logRoutesFor());

    expect(screen.getByText(bannerText, { exact: false })).toBeInTheDocument();
  });

  // Never loaded on this device, and no way to load them now: "create a routine" would say there
  // are none (resilience.md's register; keyed on the read, never on useOnlineStatus).
  it('says routines need a connection when they were never loaded here', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, unavailable: true }));
    render(logRoutesFor());

    expect(screen.getByText('Routines need a connection the first time.')).toBeInTheDocument();
    expect(screen.queryByText(bannerText, { exact: false })).not.toBeInTheDocument();
  });

  it('hides the banner while routines are still loading', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: true }));
    render(logRoutesFor());

    expect(screen.queryByText(bannerText, { exact: false })).not.toBeInTheDocument();
  });

  it('hides the banner once the person has at least one routine', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false }));
    render(logRoutesFor());

    expect(screen.queryByText(bannerText, { exact: false })).not.toBeInTheDocument();
  });

  it('dismissing the banner hides it and keeps it hidden across remounts for that person', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false }));
    const { unmount } = render(logRoutesFor());

    expect(screen.getByText(bannerText, { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(bannerText, { exact: false })).not.toBeInTheDocument();

    unmount();
    render(logRoutesFor());
    expect(screen.queryByText(bannerText, { exact: false })).not.toBeInTheDocument();
  });
});

// The shelf (Nate, 2026-12-27): ready-made workouts at the top of Log until the person has a routine, led by their
// own last workout from the day after it.
describe('the ready-made shelf', () => {
  const starter = { code: 'StArT12345', name: 'Full Body Starter', routineType: 'timed', rounds: 1, exercises: [] };
  const bench = { id: 1, name: 'Bench Press', primaryMuscles: ['chest'] };
  const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
  const workout = (startedAt) => ({ id: 40, startedAt, endedAt: startedAt, entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 100, reps: 8 }] }] });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockGallery = { creator: { name: 'Huddle' }, routines: [starter], loading: false };
    useAppState.mockReturnValue(baseAppState({ activeRoutineId: null }));
    useUI.mockReturnValue({ ...SEARCH_UI, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [bench], loading: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([]);
  });

  afterEach(() => {
    mockCanWrite = true;
  });

  const cards = () => screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent);

  it('shows Explore\u2019s workouts and the way to make your own, in place of the one line', () => {
    render(logRoutesFor());

    expect(screen.getByRole('heading', { name: 'Try a ready-made workout' })).toBeInTheDocument();
    expect(cards()).toEqual(['Full Body Starter']);
    expect(screen.getByRole('button', { name: 'make your own routine' })).toBeInTheDocument();
    expect(screen.queryByText(/For faster exercise logging/)).not.toBeInTheDocument();
  });

  // Nate, 2026-12-30: "Yes, good idea" to Strong Start second in the row, the quick workout first.
  it('has Strong Start second, and only the workouts while it isn\u2019t published', () => {
    const quick = { ...starter, code: 'Quick12345', name: 'Quick Full Body' };
    const program = (name) => ({ code: `Prog${name.length}`, name, timesAround: 1, workouts: [{ week: 1, routine: 0 }], routines: [starter] });
    mockGallery = { creator: { name: 'Huddle' }, routines: [quick, starter], programs: [program('Dumbbells at Home'), program('Strong Start')], loading: false };
    const { unmount } = render(logRoutesFor());
    expect(cards()).toEqual(['Quick Full Body', 'Strong Start', 'Full Body Starter']);
    unmount();

    mockGallery = { ...mockGallery, programs: [program('Dumbbells at Home')] };
    render(logRoutesFor());
    expect(cards()).toEqual(['Quick Full Body', 'Full Body Starter']);
  });

  // The two sit side by side and both start again with each person: with one key between them, React left the last
  // person's "Working out now" on the page (Maya invited to join Maya).
  it('leaves one "Working out now" after a switch of person', () => {
    const { rerender } = render(logRoutesFor());
    expect(screen.getAllByText(/^working-out-now/)).toHaveLength(1);
    useAppState.mockReturnValue(baseAppState({ activeRoutineId: null, activePersonId: 8 }));
    rerender(logRoutesFor());
    expect(screen.getAllByText(/^working-out-now/)).toHaveLength(1);
  });

  it('leads with their last workout from the day after it', () => {
    useHistory.mockReturnValue({ history: [workout(daysAgo(1))], loading: false, refetch: vi.fn() });
    render(logRoutesFor());

    expect(screen.getByRole('heading', { name: 'Do it again, or try another' })).toBeInTheDocument();
    expect(cards()).toEqual(['Upper push', 'Full Body Starter']);
    expect(screen.getByText('Your workout yesterday')).toBeInTheDocument();
  });

  it('still offers their last workout where Explore has nothing', () => {
    mockGallery = { creator: null, routines: [], loading: false };
    useHistory.mockReturnValue({ history: [workout(daysAgo(3))], loading: false, refetch: vi.fn() });
    render(logRoutesFor());

    expect(screen.getByRole('heading', { name: 'Do it again' })).toBeInTheDocument();
    expect(cards()).toEqual(['Upper push']);
  });

  it('is gone once they have a routine, while a workout is under way, and for a login that may only look', () => {
    const gone = () => {
      const { unmount } = render(logRoutesFor());
      expect(screen.queryByText('Try a ready-made workout')).not.toBeInTheDocument();
      unmount();
    };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false }));
    gone();
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false }));
    useLiveSession.mockReturnValue({ session: { id: null }, refetch: vi.fn() });
    gone();
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    mockCanWrite = false;
    gone();
  });

  // A program's own routines aren't on the Routines list, so somebody doing one can have no routine: its next workout
  // leads the page, not other workouts to try.
  it('is not offered to somebody doing a program, nor before it is known whether they are', () => {
    const doing = { id: 5, name: 'Strong Start', workouts: [], weeks: [], timesAround: 1 };
    try {
      for (const state of [{ programs: [doing], active: doing }, { programs: [], active: null, loading: true }]) {
        mockPrograms = state;
        const { unmount } = render(logRoutesFor());
        expect(screen.queryByText('Try a ready-made workout')).not.toBeInTheDocument();
        expect(screen.queryByText(/For faster exercise logging/)).not.toBeInTheDocument();
        unmount();
      }
    } finally {
      mockPrograms = { programs: [], active: null };
    }
  });

  // Decided by Nate, 2026-12-28: a program's next workout is on Log once.
  it('says which routine the program’s card starts, only while the card is there', () => {
    const doing = {
      id: 5, name: 'Strong Start', timesAround: 1, people: [1], mine: { entries: [] },
      workouts: [{ id: 11, week: 1, routineId: 40, name: 'Legs' }, { id: 12, week: 1, routineId: 41, name: 'Push' }],
    };
    mockPrograms = { programs: [doing], active: doing };
    useRoutines.mockReturnValue({ routines: [], everyRoutine: [{ id: 40, name: 'Legs', programId: 5, exercises: [] }], loading: false });
    try {
      const { unmount } = render(logRoutesFor());
      expect(screen.getByText('program shows routine 40')).toBeInTheDocument();
      unmount();
      mockCanWrite = false;
      render(logRoutesFor());
      expect(screen.queryByText(/program shows routine|left out with no card/)).not.toBeInTheDocument();
    } finally {
      mockPrograms = { programs: [], active: null };
    }
  });

  it('stays closed once closed', () => {
    const { unmount } = render(logRoutesFor());
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Try a ready-made workout')).not.toBeInTheDocument();
    unmount();

    render(logRoutesFor());
    expect(screen.queryByText('Try a ready-made workout')).not.toBeInTheDocument();
  });
});

// Creating an exercise stopped opening its detail screen while ONLINE: handleExerciseCreated
// awaited an invalidation of queryKeys.exercises()/personExercises() -- the exact two keys
// insertOptimisticExercise had just written the new exercise into -- so the optimistic row was
// evicted milliseconds before it was opened, and selectedExercise resolved to null.
// Offline the same await is a no-op (a paused query's invalidation resolves immediately), which is
// why every existing spec ran in a mode where the bug is invisible. See
// docs/incidents/2026-08-19-exercise-create-navigation-lost-online.md.
describe('opening a newly created exercise', () => {
  // Never-settling refetches. This is the whole point of the test: if handleExerciseCreated ever
  // awaits one of these again, the exercise is never opened and the assertions below fail --
  // which is exactly the shape the online bug had.
  const neverSettles = () => vi.fn(() => new Promise(() => {}));

  beforeEach(() => {
    vi.clearAllMocks();
    clearExerciseIdMap();
    useUI.mockReturnValue({ ...SEARCH_UI, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], loading: false, refetch: neverSettles() });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: neverSettles() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: neverSettles() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, fetchedAfterMount: true }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([]);
  });

  afterEach(() => clearExerciseIdMap());

  it('selects the new exercise immediately, without waiting on a catalog refetch', async () => {
    const appState = baseAppState({ selectedExerciseId: null, activeRoutineId: null });
    useAppState.mockReturnValue(appState);
    renderWithQuery(logRoutesFor());

    fireEvent.click(screen.getByRole('button', { name: 'mock-add-own' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add', exact: true }));

    // The optimistic temp id, opened straight off the row the modal just wrote into the cache.
    // The temp -> real swap happens later, via LogTab's mutation-cache subscription.
    await waitFor(() => expect(routed.pathname).toMatch(/^\/app\/log\/exercise\/temp-exercise-/));
  });

  it('migrates a restored temp selection to the real id already waiting in the map', () => {
    // The mutation-cache subscription only ever sees mappings recorded from the moment it
    // subscribes. A create can sync while LogTab is unmounted -- another tab, or during boot --
    // leaving a temp selection restored from persisted state with a real id already on hand.
    setExerciseIdMapping('temp-exercise-restored', 4242);
    const appState = baseAppState({ selectedExerciseId: 'temp-exercise-restored', activeRoutineId: null });
    useAppState.mockReturnValue(appState);

    renderWithQuery(logRoutesFor());

    // In place: the same screen, now under the real id.
    expect(routed.pathname).toBe('/app/log/exercise/4242');
  });

  // A reload within a second of the create landing restores lists saved before it did (#651). Both
  // shapes of that, with the URL already on the real id.
  describe('restored from lists saved before the create landed', () => {
    it('finds the new exercise under its temp id, and hands on the real one', () => {
      setExerciseIdMapping('temp-exercise-xyz', 42);
      useExercises.mockReturnValue({ exercises: [{ id: 'temp-exercise-xyz', name: 'Zorp Squat' }], loading: false, refetch: vi.fn() });
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 42, activeRoutineId: null }));
      render(logRoutesFor());

      expect(screen.getByText('exercise-detail')).toHaveAttribute('data-exercise-id', '42');
    });

    function openMissing() {
      const refetchCatalog = vi.fn();
      const refetchPerson = vi.fn().mockResolvedValue();
      useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }], loading: false, refetch: refetchCatalog });
      usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: refetchPerson });
      useAppState.mockReturnValue(baseAppState({ selectedExerciseId: 42, activeRoutineId: null }));
      const view = render(logRoutesFor());
      view.rerender(logRoutesFor());
      return { refetchCatalog, refetchPerson };
    }

    it('fetches both lists once when neither has it', () => {
      const { refetchCatalog, refetchPerson } = openMissing();
      expect(refetchCatalog).toHaveBeenCalledTimes(1);
      expect(refetchPerson).toHaveBeenCalledTimes(1);
    });

    it('leaves the lists alone while another create is waiting to sync', () => {
      const waiting = appQueryClient.getMutationCache().build(
        appQueryClient,
        { mutationKey: CREATE_EXERCISE_MUTATION_KEY },
        { status: 'pending', isPaused: true, variables: { tempId: 'temp-exercise-other', name: 'Other' } },
      );
      try {
        const { refetchCatalog, refetchPerson } = openMissing();
        expect(refetchCatalog).not.toHaveBeenCalled();
        expect(refetchPerson).not.toHaveBeenCalled();
      } finally {
        appQueryClient.getMutationCache().remove(waiting);
      }
    });
  });

  it('leaves an unmapped temp selection alone', () => {
    // Still queued in the outbox: the temp id is the right thing to be looking at, and the
    // subscription will migrate it when the create syncs.
    const appState = baseAppState({ selectedExerciseId: 'temp-exercise-queued', activeRoutineId: null });
    useAppState.mockReturnValue(appState);

    renderWithQuery(logRoutesFor());

    expect(routed.pathname).toBe('/app/log/exercise/temp-exercise-queued');
  });
});

// The search is its own SCREEN (ExerciseSearchScreen), opened from the Log page's search "field".
// What makes it hold on an iPhone is the ORDER inside the tap: the screen renders, the page goes
// to the top, and the screen's field is focused -- all before the click handler returns, so iOS
// raises the keyboard for a field that never moves. docs/architecture/exercise-search-history.md.
describe('LogTab exercise search screen', () => {
  let scrollY;

  beforeEach(() => {
    vi.clearAllMocks();
    // The real thing is UIContext state; a hook-backed stand-in keeps it in LogTab, which also
    // proves LogTab is NOT remounted when the route switches between /app/log and /app/log/search
    // (a remount would drop this state and the test would see the screen vanish).
    useUI.mockImplementation(function useSearchUI() {
      const [open, setOpen] = useState(false);
      return { showToast: vi.fn(), exerciseSearchOpen: open, setExerciseSearchOpen: setOpen };
    });
    useAppState.mockReturnValue(baseAppState({ activeRoutineId: null }));
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }], loading: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, isFetching: false, fetchedAfterMount: true }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([]);
    scrollY = 640;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY);
    vi.spyOn(window, 'scrollTo').mockImplementation((x, y) => {
      scrollY = y;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Both routes render LogTab, as App.jsx does; the probe reports where the router is.
  function renderLog(entries = '/app/log') {
    const where = { pathname: null, navigate: null };
    function Probe() {
      where.pathname = useLocation().pathname;
      where.navigate = useNavigate();
      return null;
    }
    const element = (
      <>
        <LogTab />
        <Probe />
      </>
    );
    render(
      <MemoryRouter initialEntries={Array.isArray(entries) ? entries : [entries]}>
        <Routes>
          <Route path="/app/log" element={element} />
          <Route path="/app/log/search" element={element} />
          <Route path="/app/log/exercise/:exerciseId" element={element} />
          <Route path="/app/history" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    return where;
  }

  function searchScreen() {
    return screen.queryByRole('region', { name: 'Exercise search' });
  }

  it('a tap renders the screen, scrolls to the top and focuses its field, all inside the click', async () => {
    const where = renderLog();
    const page = screen.getByText('exercise-picker').closest('[hidden], div');

    let duringClick;
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    // fireEvent.click returns after the handler: nothing has been allowed to render since.
    duringClick = {
      screen: searchScreen(),
      focused: document.activeElement,
      scrolledTo: scrollY,
    };

    expect(duringClick.screen, 'the screen rendered inside the click').not.toBeNull();
    expect(duringClick.focused).toBe(within(duringClick.screen).getByPlaceholderText('Search all exercises'));
    expect(duringClick.focused).toHaveValue('');
    expect(duringClick.scrolledTo, 'the page is at the top, where the screen is').toBe(0);
    // The Log page is still there, hidden: lists keep their state for the way back.
    expect(screen.getByText('exercise-picker')).not.toBeVisible();
    expect(page).toBeInTheDocument();
    // The route follows, so Back can close it.
    await waitFor(() => expect(where.pathname).toBe('/app/log/search'));
    expect(searchScreen(), 'switching route did not remount LogTab').not.toBeNull();
  });

  it('Cancel goes back: the Log page is shown again where it was, and what was typed is gone', async () => {
    const where = renderLog();
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    await waitFor(() => expect(where.pathname).toBe('/app/log/search'));
    fireEvent.change(within(searchScreen()).getByPlaceholderText('Search all exercises'), { target: { value: 'bench' } });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(where.pathname).toBe('/app/log'));
    await waitFor(() => expect(searchScreen()).toBeNull());
    expect(screen.getByText('exercise-picker')).toBeVisible();
    expect(scrollY, 'back where the Log page was').toBe(640);

    // Cancel means "never mind": the next search starts empty.
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    expect(within(searchScreen()).getByPlaceholderText('Search all exercises')).toHaveValue('');
  });

  it('the browser’s Back closes it the same way', async () => {
    const where = renderLog();
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    await waitFor(() => expect(where.pathname).toBe('/app/log/search'));

    act(() => where.navigate(-1));

    await waitFor(() => expect(searchScreen()).toBeNull());
    expect(where.pathname).toBe('/app/log');
    expect(screen.getByText('exercise-picker')).toBeVisible();
  });

  // Back goes to the screen you came from (Nate, 2026-11-29). The selection is app state, so every
  // screen of the Log tab is one URL; each opened exercise gets its own history entry, and the search's
  // entry keeps its results for the way back. Before, Back popped to an entry with the same address
  // and nothing changed on screen.
  describe('Back from an exercise', () => {
    function exerciseShown() {
      return screen.queryByText('exercise-detail') !== null;
    }

    async function chooseBenchFromSearch(where, { term = 'bench', scrolledTo = 300 } = {}) {
      fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
      await waitFor(() => expect(where.pathname).toBe('/app/log/search'));
      fireEvent.change(within(searchScreen()).getByPlaceholderText('Search all exercises'), { target: { value: term } });
      const result = await within(searchScreen()).findByRole('button', { name: 'Bench Press' });
      scrollY = scrolledTo; // the person scrolled the results before choosing
      fireEvent.click(result);
      await waitFor(() => expect(searchScreen()).toBeNull());
      await waitFor(() => expect(where.pathname).toBe('/app/log/exercise/1'));
      expect(exerciseShown()).toBe(true);
    }

    it('from a search result, Back reopens those results as they were, then the Log page', async () => {
      const where = renderLog();
      await chooseBenchFromSearch(where);

      act(() => where.navigate(-1));

      await waitFor(() => expect(searchScreen()).not.toBeNull());
      expect(where.pathname).toBe('/app/log/search');
      expect(exerciseShown()).toBe(false);
      const field = within(searchScreen()).getByPlaceholderText('Search all exercises');
      expect(field, 'the term is kept').toHaveValue('bench');
      expect(document.activeElement, 'no tap, so no keyboard').not.toBe(field);
      await within(searchScreen()).findByRole('button', { name: 'Bench Press' });
      await waitFor(() => expect(scrollY, 'where the results were scrolled').toBe(300));

      act(() => where.navigate(-1));

      await waitFor(() => expect(searchScreen()).toBeNull());
      expect(where.pathname).toBe('/app/log');
      expect(screen.getByText('exercise-picker')).toBeVisible();
    });

    it('the reopened results work like a tapped search: a choice opens it, Cancel goes to the Log page', async () => {
      const where = renderLog();
      await chooseBenchFromSearch(where);
      act(() => where.navigate(-1));
      await waitFor(() => expect(searchScreen()).not.toBeNull());

      fireEvent.click(await within(searchScreen()).findByRole('button', { name: 'Bench Press' }));
      await waitFor(() => expect(exerciseShown()).toBe(true));
      act(() => where.navigate(-1));
      await waitFor(() => expect(searchScreen()).not.toBeNull());
      expect(within(searchScreen()).getByPlaceholderText('Search all exercises')).toHaveValue('bench');

      fireEvent.click(within(searchScreen()).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(searchScreen()).toBeNull());
      expect(where.pathname).toBe('/app/log');
      expect(screen.getByText('exercise-picker')).toBeVisible();
      // A search opened by a tap still starts empty.
      fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
      expect(within(searchScreen()).getByPlaceholderText('Search all exercises')).toHaveValue('');
    });

    it('from the Log page (a favorite, a previously logged exercise), Back goes to the Log page; Forward reopens it', async () => {
      const where = renderLog();
      fireEvent.click(screen.getByRole('button', { name: 'mock-pick-bench' }));
      await waitFor(() => expect(exerciseShown()).toBe(true));

      act(() => where.navigate(-1));

      await waitFor(() => expect(exerciseShown()).toBe(false));
      expect(screen.getByText('exercise-picker')).toBeVisible();
      expect(searchScreen()).toBeNull();

      act(() => where.navigate(1));
      await waitFor(() => expect(exerciseShown()).toBe(true));
    });

    // "← Log" opens the Log page, as it says, from wherever the exercise was opened -- a plain new
    // screen, so Back from it returns to the exercise (where you came from), and the Back after that
    // to where the exercise came from. No press is dead: each one changes the screen.
    it('"← Log" from the Log page opens it; Back returns to the exercise, then the Log page before it', async () => {
      const where = renderLog(['/app/history', '/app/log']);
      fireEvent.click(screen.getByRole('button', { name: 'mock-pick-bench' }));
      await waitFor(() => expect(exerciseShown()).toBe(true));

      fireEvent.click(screen.getByRole('button', { name: '← Log' }));
      await waitFor(() => expect(exerciseShown()).toBe(false));
      expect(where.pathname).toBe('/app/log');
      expect(screen.getByText('exercise-picker')).toBeVisible();

      act(() => where.navigate(-1));
      await waitFor(() => expect(exerciseShown()).toBe(true));
      act(() => where.navigate(-1));
      await waitFor(() => expect(exerciseShown()).toBe(false));
      expect(where.pathname).toBe('/app/log');
      act(() => where.navigate(-1));
      await waitFor(() => expect(where.pathname).toBe('/app/history'));
    });

    it('"← Log" from a search result opens the Log page, not the results; Back returns to the exercise', async () => {
      const where = renderLog();
      await chooseBenchFromSearch(where);

      fireEvent.click(screen.getByRole('button', { name: '← Log' }));
      await waitFor(() => expect(exerciseShown()).toBe(false));
      expect(where.pathname).toBe('/app/log');
      expect(searchScreen()).toBeNull();
      expect(screen.getByText('exercise-picker')).toBeVisible();

      act(() => where.navigate(-1));
      await waitFor(() => expect(exerciseShown()).toBe(true));
      act(() => where.navigate(-1));
      await waitFor(() => expect(searchScreen()).not.toBeNull());
    });

    // A deleted exercise's screen is gone from under you: it goes BACK (useGoBack), never opens the
    // Log page on top of an address that now shows nothing. MemoryRouter keeps no history.state, so
    // this is useGoBack's no-history fallback: the Log page, replacing the deleted exercise's entry.
    it('deleting the exercise leaves its screen without leaving its address behind', async () => {
      const where = renderLog(['/app/history', '/app/log/exercise/1']);
      expect(exerciseShown()).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'mock-deleted' }));

      await waitFor(() => expect(where.pathname).toBe('/app/log'));
      act(() => where.navigate(-1));
      await waitFor(() => expect(where.pathname).toBe('/app/history'));
    });

    it('a reload on the exercise keeps it open, and Back still reopens the results', async () => {
      // MemoryRouter cannot reload; starting on the same entries is what a reload restores.
      const where = renderLog(['/app/log', { pathname: '/app/log/search', state: { searchTerm: 'bench', scrollY: 0 } }, '/app/log/exercise/1']);
      expect(exerciseShown()).toBe(true);

      act(() => where.navigate(-1));

      await waitFor(() => expect(searchScreen()).not.toBeNull());
      expect(within(searchScreen()).getByPlaceholderText('Search all exercises')).toHaveValue('bench');
    });
  });

  // Only a tap can raise the keyboard, so the screen never opens by itself: a reload or a restored
  // lastTab on the search route lands on the Log page.
  it('arriving on the search route without a tap lands on the Log page', async () => {
    const where = renderLog('/app/log/search');
    await waitFor(() => expect(where.pathname).toBe('/app/log'));
    expect(searchScreen()).toBeNull();
    expect(screen.getByText('exercise-picker')).toBeVisible();
  });

  it('"+ Add your own exercise" on the screen opens the Add dialog over it, from what was typed', async () => {
    renderWithQuery(
      <MemoryRouter initialEntries={['/app/log']}>
        <Routes>
          <Route path="/app/log" element={<LogTab />} />
          <Route path="/app/log/search" element={<LogTab />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    fireEvent.change(within(searchScreen()).getByPlaceholderText('Search all exercises'), { target: { value: 'bench' } });
    fireEvent.click(within(searchScreen()).getByRole('button', { name: '+ Add your own exercise' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('bench')).toBeInTheDocument();
    expect(searchScreen(), 'the search stays underneath').not.toBeNull();
  });

  // The screen lists the LIBRARY: it waits for the library, not the person's own list (which often
  // lands first). Before, it said "All exercises" / "No exercises yet" until the library arrived.
  it('waits for the library, not the person’s own list', async () => {
    useExercises.mockReturnValue({ exercises: [], loading: true, unavailable: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    renderLog();
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(within(searchScreen()).queryByText('All exercises')).toBeNull();
    expect(within(searchScreen()).queryByText('No exercises yet. Add your own below.')).toBeNull();
  });

  it('says the library needs a connection when it cannot be fetched', async () => {
    useExercises.mockReturnValue({ exercises: [], loading: false, unavailable: true });
    renderLog();
    fireEvent.click(screen.getByRole('button', { name: 'mock-open-search' }));
    expect(
      await within(searchScreen()).findByText('The exercise library needs a connection the first time. You can still add your own exercise.'),
    ).toBeInTheDocument();
  });
});

describe('"Working out now"', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCanWrite = true;
    useUI.mockReturnValue({ ...SEARCH_UI, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }, { id: 2, name: 'Overhead Press' }], loading: false });
    usePersonExercises.mockReturnValue({ exercises: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useTags.mockReturnValue({ tags: [], loading: false, refetch: vi.fn().mockResolvedValue() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, isFetching: false, fetchedAfterMount: true }));
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    useHistory.mockReturnValue({ history: [], loading: false, refetch: vi.fn() });
    useSessionEntries.mockReturnValue([
      { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 1 }] },
      { exerciseId: 2, exerciseName: 'Overhead Press', sets: [] },
    ]);
  });
  afterEach(() => {
    mockCanWrite = true;
  });
  const show = (state) => {
    useAppState.mockReturnValue(baseAppState({ activeRoutineId: null, ...state }));
    render(logRoutesFor());
  };

  it('is told what they have done, and Join in opens their own screen for the exercise', () => {
    show();
    fireEvent.click(screen.getByText('working-out-now, done 1'));
    expect(routed.pathname).toBe('/app/log/exercise/2');
    expect(screen.queryByText(/^working-out-now/)).toBeNull();
  });

  it.each([
    ['an exercise is open', { selectedExerciseId: 1 }],
    ['a routine is under way', { activeRoutineId: 9 }],
    ['a past workout is open', { editingSession: { id: 55, startedAt: '2026-07-15T12:00:00Z' } }],
  ])('is not there while %s', (_, state) => {
    show(state);
    expect(screen.queryByText(/^working-out-now/)).toBeNull();
  });

  it('is not there for a login that may only look', () => {
    mockCanWrite = false;
    show();
    expect(screen.queryByText(/^working-out-now/)).toBeNull();
  });
});
