import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// This tab's data hooks are all mocked, but OfflineDataNotice reads the durable outbox count
// straight off the mutation cache, so the tree still needs a real QueryClient around it.
import { renderWithQuery } from '../../test/queryWrapper';
import RoutinesTab from './RoutinesTab';
import { useAppState } from '../../context/AppStateContext';
import { listPrograms } from '../../api/programs';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useGallery } from '../../hooks/useGallery';
import { useLiveSession } from '../../hooks/useLiveSession';
import { copyRoutine, reorderRoutines } from '../../api/routines';
import { listLiveRoutineGroups } from '../../api/routineGroups';
import { TOUR_ANCHORS, TOUR_STEPS } from '../onboarding/tourSteps';
import { appendExercises, draftFromRoutine, setDraftName } from './routineDraft';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../hooks/usePersonExercises', () => ({ usePersonExercises: vi.fn() }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));
// Explore's gallery: empty unless a test fills it, so Explore stays away.
vi.mock('../../hooks/useGallery', () => ({ useGallery: vi.fn(() => ({ creator: null, routines: [] })) }));
// Whether a workout is under way when a routine starts (the run's freshWorkout).
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: vi.fn(() => ({ session: null })) }));
vi.mock('../../api/programs', async (importOriginal) => ({ ...(await importOriginal()), listPrograms: vi.fn(() => Promise.resolve([])) }));
vi.mock('../../api/routines', () => ({ copyRoutine: vi.fn(async () => []), removeRoutine: vi.fn(), reorderRoutines: vi.fn() }));
let mockTimedPlay = null;
vi.mock('../../context/TimedPlayContext', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, useTimedPlay: () => mockTimedPlay ?? real.useTimedPlay() };
});
vi.mock('../../api/routineGroups', () => ({ listLiveRoutineGroups: vi.fn(() => Promise.resolve([])) }));

const routine = {
  id: 1,
  name: 'Push day',
  exercises: [{ exerciseId: 1, exerciseName: 'Bench Press' }],
};

// The card (the routines list hand-off, loop 1): Start is the round "Start <name>" on the card; Edit,
// Copy to…, View progress and Delete are in its ⋯ sheet; Reorder routines is in the sort sheet.
function startButtons() {
  return screen.queryAllByRole('button', { name: /^Start / });
}

function openMenu(name) {
  fireEvent.click(screen.getByRole('button', { name: `More: ${name}` }));
  return within(screen.getByRole('group', { name: `Options for ${name}` }));
}

function closeSheet() {
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
}

function openSort() {
  fireEvent.click(screen.getByRole('button', { name: /^Sort: / }));
}

function cardNamed(name) {
  return screen.getAllByTestId('routine-card').find((c) => c.querySelector('.routine-card-open')?.textContent === name);
}

// A tag on a card, never the filter chip of the same word above the list.
function cardTags(word) {
  return screen.queryAllByText(word, { exact: true }).filter((el) => el.closest('[data-testid="routine-card"]'));
}

describe('RoutinesTab offline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useAppState.mockReturnValue({ activePersonId: 7, startRoutine: vi.fn(), setRoutineSort: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7 }, { id: 8 }] });
    useUI.mockReturnValue({ openConfirm: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    usePersonExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [routine],
      loading: false,
      isFetching: false,
      refetch: vi.fn(),
      updatedAt: new Date('2026-07-22T15:00:00').getTime(),
    }));
  });
  afterEach(() => onlineManager.setOnline(true));

  // Ending both later shows the workout's card after the routine's end sheet only when the workout held
  // more than the routine, which is decided here, at Start (EndWorkoutSheet).
  it('starts a routine saying whether a workout was already under way', () => {
    const startRoutine = vi.fn();
    useAppState.mockReturnValue({ activePersonId: 7, startRoutine });
    useLiveSession.mockReturnValue({ session: null });
    const { unmount } = renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Start Push day' }));
    expect(startRoutine).toHaveBeenLastCalledWith(1, { routineName: 'Push day', freshWorkout: true });
    unmount();

    useLiveSession.mockReturnValue({ session: { id: 55, startedAt: '2026-07-22T15:00:00Z' } });
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Start Push day' }));
    expect(startRoutine).toHaveBeenLastCalledWith(1, { routineName: 'Push day', freshWorkout: false });
  });

  // Duet, Dec 11: the card said how long but not how many rounds.
  it("a timed routine's card names its length, a self-paced one its size", () => {
    const circuit = {
      id: 3,
      name: 'Circuit',
      routineType: 'timed',
      rounds: 3,
      exercises: [{ exerciseId: 1, exerciseName: 'Run', stepMode: 'countdown', durationSeconds: 60 }],
    };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [circuit, routine], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: 1 }));
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    // Its length never splits inside a phrase ("3" at a line's end, "min" on the next). The rounds are the ×3 on
    // the drawings, and the routine's page.
    expect(cardNamed('Circuit').querySelector('.routine-card-facts').textContent).toBe('About\u00a03\u00a0min · Timed');
    // A standard routine: the count, no length.
    expect(cardNamed('Push day').querySelector('.routine-card-facts').textContent).toBe('1\u00a0exercise · Self-paced');
  });

  it('leaves New/Edit/Copy/Delete enabled and hides the offline notice while online', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    expect(screen.getByRole('button', { name: 'New routine' })).not.toBeDisabled();
    const menu = openMenu('Push day');
    expect(menu.getByRole('button', { name: 'Edit' })).not.toBeDisabled();
    expect(menu.getByRole('button', { name: 'Copy to…' })).not.toBeDisabled();
    expect(menu.getByRole('button', { name: 'Delete' })).not.toBeDisabled();
    expect(screen.queryByText(/Offline/)).not.toBeInTheDocument();
  });

  // Cheap and high-value: stops a refactor silently deleting an attribute nothing else in this
  // file references. OfflineDisabledWrap clones its child in place, which must preserve it.
  it('anchors "New routine" for the onboarding tour with nothing on Explore', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'New routine' })).toHaveAttribute('data-tour-anchor', TOUR_ANCHORS.ROUTINES);
  });

  it('disables New/Edit/Copy/Delete and shows the offline data notice while offline', () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast });
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    act(() => onlineManager.setOnline(false));

    // Taps are answered, not swallowed: it says why (Duet, 2026-12-25).
    const newRoutine = screen.getByRole('button', { name: 'New routine' });
    expect(newRoutine).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(newRoutine);
    expect(showToast).toHaveBeenCalledWith('Creating a routine needs a connection.');
    // A disabled row says why under its label, which joins its accessible name.
    const menu = openMenu('Push day');
    expect(menu.getByRole('button', { name: /^Edit/ })).toBeDisabled();
    expect(menu.getByRole('button', { name: /^Copy to…/ })).toBeDisabled();
    expect(menu.getByRole('button', { name: /^Delete/ })).toBeDisabled();
    expect(menu.getByText('Editing a routine needs a connection.')).toBeInTheDocument();
    // View progress is a read, and works offline.
    expect(menu.getByRole('button', { name: 'View progress' })).not.toBeDisabled();
    expect(screen.getByText(/Offline.*data as of/)).toBeInTheDocument();
  });

  it('says routines need a connection when they were never loaded here, never "No routines yet"', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, unavailable: true, isFetching: false, refetch: vi.fn(), updatedAt: 0 }));
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    expect(screen.getByText('Routines need a connection the first time.')).toBeInTheDocument();
    expect(screen.queryByText('No routines yet.')).not.toBeInTheDocument();
  });

  it('still says "No routines yet" for a person who has none', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, unavailable: false, isFetching: false, refetch: vi.fn(), updatedAt: 1 }));
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    expect(screen.getByText('No routines yet.')).toBeInTheDocument();
    expect(screen.queryByText('Routines need a connection the first time.')).not.toBeInTheDocument();
  });

  // Phase 1d: how often each routine has been done, and the way into its report.
  it('shows how often a routine has been done and opens its report', () => {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [{ ...routine, timesDone: 6, lastDoneAt: '2026-12-03T18:00:00Z' }],
      loading: false,
      isFetching: false,
      refetch: vi.fn(),
      updatedAt: 1,
    }));
    renderWithQuery(
      <MemoryRouter initialEntries={['/app/routines']}>
        <Routes>
          <Route path="/app/routines" element={<RoutinesTab />} />
          <Route path="/app/routines/:routineId/report" element={<div>report page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/^Done 6 times · last /)).toBeInTheDocument();
    fireEvent.click(openMenu('Push day').getByRole('button', { name: 'View progress' }));
    expect(screen.getByText('report page')).toBeInTheDocument();
  });

  it('says a routine never done is not done yet', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    expect(screen.getByText('Not done yet')).toBeInTheDocument();
  });

  it('still lets a routine be started while offline (purely local, no network)', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    act(() => onlineManager.setOnline(false));

    expect(screen.getByRole('button', { name: 'Start Push day' })).not.toBeDisabled();
  });
});


// Reordering is a MODE, not always-visible handles, opened from the sort sheet (the hand-off), and
// routine CRUD is online-gated so a mode gives exactly one control to OfflineDisabledWrap.
//
// Only the KEYBOARD path is exercised here, and that is the whole reason it exists rather than
// dnd-kit's KeyboardSensor: that sensor derives the next slot from measured DOM rects, and jsdom
// lays nothing out. The pointer path is proven in e2e/tests/routine-reorder.spec.ts.
describe('RoutinesTab reordering', () => {
  const push = { id: 1, name: 'Push day', exercises: [{ exerciseId: 1, exerciseName: 'Bench Press' }] };
  const pull = { id: 2, name: 'Pull day', exercises: [{ exerciseId: 2, exerciseName: 'Barbell Row' }] };
  const legs = { id: 3, name: 'Leg day', exercises: [{ exerciseId: 3, exerciseName: 'Back Squat' }] };
  let refetch;

  function setRoutines(list) {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: list,
      loading: false,
      isFetching: false,
      refetch,
      updatedAt: new Date('2026-07-22T15:00:00').getTime(),
    }));
  }

  function enterReorderMode() {
    openSort();
    fireEvent.click(screen.getByRole('button', { name: 'Reorder routines' }));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    refetch = vi.fn();
    useAppState.mockReturnValue({ activePersonId: 7, startRoutine: vi.fn(), setRoutineSort: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7 }, { id: 8 }] });
    useUI.mockReturnValue({ openConfirm: vi.fn(), showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    usePersonExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    reorderRoutines.mockResolvedValue([]);
    setRoutines([push, pull, legs]);
  });
  afterEach(() => onlineManager.setOnline(true));

  // One routine cannot be reordered, so the control would be a control that does nothing.
  it('offers no Reorder control with a single routine', () => {
    setRoutines([push]);
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    openSort();

    expect(screen.getByRole('button', { name: 'Your order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reorder routines' })).not.toBeInTheDocument();
  });

  it('swaps the row actions for grip handles on entering the mode, and back again on Done', async () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    expect(startButtons()).toHaveLength(3);

    enterReorderMode();
    expect(startButtons()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'New routine' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reorder: Push day (1 of 3)' })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });
    expect(startButtons()).toHaveLength(3);
  });

  it('reorders with the arrow keys and announces the move', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    enterReorderMode();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Leg day (3 of 3)' }), { key: 'ArrowUp' });

    expect(screen.getByRole('button', { name: 'Reorder: Leg day (2 of 3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reorder: Pull day (3 of 3)' })).toBeInTheDocument();
    expect(screen.getByText('Leg day moved to position 2 of 3.')).toBeInTheDocument();
  });

  it('ignores an arrow key that would move a routine out of the list', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    enterReorderMode();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Push day (1 of 3)' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Leg day (3 of 3)' }), { key: 'ArrowDown' });

    expect(screen.getByRole('button', { name: 'Reorder: Push day (1 of 3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reorder: Leg day (3 of 3)' })).toBeInTheDocument();
  });

  // Duet loop 4: an icon button beside the search. Loop 5 (N6) took the chips, and the label beside
  // them with it: the sort in use is in the button's name.
  it('names the sort on its icon button, with no label and no chips beside it', () => {
    const { container } = renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    const button = screen.getByRole('button', { name: 'Sort: Your order' });
    expect(button).toHaveTextContent('');
    expect(container.querySelector('.routines-sort-label')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Filter routines' })).toBeNull();
  });

  // ONE request carrying the whole arrangement, not one per move -- the draft is local until Done.
  it('commits the whole order in a single request on Done', async () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    enterReorderMode();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Leg day (3 of 3)' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Leg day (2 of 3)' }), { key: 'ArrowUp' });
    expect(reorderRoutines).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });

    expect(reorderRoutines).toHaveBeenCalledTimes(1);
    expect(reorderRoutines).toHaveBeenCalledWith(7, [3, 1, 2]);
    expect(refetch).toHaveBeenCalled();
  });

  // Opening the mode and closing it again is not a write. Skipping it also stops the gate
  // refusing a no-op offline, which would read as "reordering is broken".
  it('sends nothing when the order was not actually changed', async () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    enterReorderMode();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });

    expect(reorderRoutines).not.toHaveBeenCalled();
    expect(startButtons()).toHaveLength(3);
  });

  // A gated write has no outbox behind it, so a failure must not also cost the arrangement the
  // person just built -- the same call ImportDataModal makes by staying open on failure.
  it('keeps the mode open with the draft intact when the commit fails', async () => {
    reorderRoutines.mockRejectedValue(new Error('boom'));
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    enterReorderMode();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Leg day (3 of 3)' }), { key: 'ArrowUp' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });

    // findBy, not getBy: Done is the shared Button, which holds its spinner for a minimum 400ms
    // after the commit settles and hides the label meanwhile -- so for that beat the button has no
    // accessible name. What this test pins is that the mode SURVIVES the failure, not how fast.
    expect(await screen.findByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reorder: Leg day (2 of 3)' })).toBeInTheDocument();
  });

  it('disables the Reorder control while offline rather than failing on Done', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);

    act(() => onlineManager.setOnline(false));
    openSort();

    expect(screen.getByRole('button', { name: /^Reorder routines/ })).toBeDisabled();
    expect(screen.getByText('Reordering routines needs a connection.')).toBeInTheDocument();
  });

  // The draft describes THIS person's routines. RoutinesTab is not remounted on a person switch,
  // so without the reset one person's half-finished arrangement would be showing on another's
  // list -- and Done would commit it against the wrong personId.
  it('abandons an open reorder when the active person changes', () => {
    const { rerender, queryClient } = renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    enterReorderMode();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();

    // Re-render through the SAME provider instance rather than a fresh one. A new client would
    // remount the whole tree, which would clear the draft for the wrong reason and prove nothing
    // -- what has to hold is that the effect resets it while the component stays mounted.
    useAppState.mockReturnValue({ activePersonId: 8, startRoutine: vi.fn(), setRoutineSort: vi.fn() });
    rerender(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter><RoutinesTab /></MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New routine' })).toBeInTheDocument();
    expect(startButtons()).toHaveLength(3);
  });
});


// Building and editing happen on the builder's own page (RoutineBuilder.jsx). The tab's part is
// the way in, and the draft left half-done on this device.
describe('RoutinesTab and the routine builder', () => {
  const push = { id: 1, name: 'Push day', exercises: [{ exerciseId: 1, exerciseName: 'Bench Press' }] };
  const pull = { id: 2, name: 'Pull day', exercises: [{ exerciseId: 2, exerciseName: 'Barbell Row' }] };
  let openConfirm;
  let clearRoutineDraft;

  function Where() {
    return <div data-testid="where">{useLocation().pathname}</div>;
  }

  function renderTab(routineDraft = null) {
    useAppState.mockReturnValue({ activePersonId: 7, startRoutine: vi.fn(), routineDraft, clearRoutineDraft });
    return renderWithQuery(
      <MemoryRouter initialEntries={['/app/routines']}>
        <RoutinesTab />
        <Where />
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    openConfirm = vi.fn();
    clearRoutineDraft = vi.fn();
    useAuth.mockReturnValue({ people: [{ id: 7 }] });
    useUI.mockReturnValue({ openConfirm, showToast: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    usePersonExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, pull], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null }));
  });
  afterEach(() => onlineManager.setOnline(true));

  // N7 (Duet loop 5): with routines in the gallery, someone with none of their own opens on Explore,
  // and anyone with one opens on Routines.
  describe('which view the tab opens on', () => {
    const gallery = { id: 90, name: 'Huddle Quick Start', exercises: [{ exerciseId: 1, exerciseName: 'Bench Press' }] };
    beforeEach(() => useGallery.mockReturnValue({ creator: null, routines: [gallery] }));
    afterEach(() => useGallery.mockReturnValue({ creator: null, routines: [] }));

    function shown() {
      const toggle = within(screen.getByRole('group', { name: 'Show' }));
      return toggle.getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;
    }

    it('opens on Explore with none of their own, and on Routines with one', () => {
      useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null }));
      const { unmount } = renderTab();
      expect(shown()).toBe('Explore');
      unmount();

      useRoutines.mockReturnValue(routinesAnswer({ routines: [push], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null }));
      renderTab();
      expect(shown()).toBe('Routines');
    });

    // Nate, 2026-12-30: the lone New routine button "is just kind of floating", so the tour's routines step shows
    // Explore's ready-made ones, to someone with routines of their own too.
    describe("during the tour's routines step", () => {
      const anchors = () => [...document.querySelectorAll(`[data-tour-anchor="${TOUR_ANCHORS.ROUTINES}"]`)];
      beforeEach(() => {
        useGallery.mockReturnValue({ creator: { key: 'huddle', name: 'Huddle' }, routines: [gallery], programs: [] });
        const stepIndex = TOUR_STEPS.findIndex((s) => s.anchor === TOUR_ANCHORS.ROUTINES);
        useUI.mockReturnValue({ openConfirm, showToast: vi.fn(), tour: { stepIndex } });
      });
      afterEach(() => vi.unstubAllGlobals());

      it('shows Explore and points at its cards', () => {
        renderTab();
        expect(shown()).toBe('Explore');
        expect(anchors()).toHaveLength(1);
        expect(within(anchors()[0]).getByText('Huddle Quick Start')).toBeInTheDocument();
      });

      it("points at the switch where the cards and the tour's card don't both fit", () => {
        vi.stubGlobal('matchMedia', (query) => ({
          matches: query.includes('max-height'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
        }));
        renderTab();
        expect(shown()).toBe('Explore');
        expect(anchors()).toEqual([screen.getByRole('group', { name: 'Show' })]);
      });
    });

    // The same while their list is still loading: New routine is on screen from the first frame.
    it('stays on Routines when the gallery arrives while their list is still loading', () => {
      useGallery.mockReturnValue({ creator: null, routines: [] });
      useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: true, isFetching: true, refetch: vi.fn(), updatedAt: null }));
      const view = renderTab();

      useGallery.mockReturnValue({ creator: null, routines: [gallery] });
      useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null }));
      view.rerender(
        <QueryClientProvider client={view.queryClient}>
          <MemoryRouter initialEntries={['/app/routines']}>
            <RoutinesTab />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(shown()).toBe('Routines');
    });

    // Back from saving a first routine, the list held is the empty one from before the save until
    // its refetch lands. The landing must wait for that, not settle on Explore beside the new routine.
    it('opens on Routines once a refetch brings their first routine', () => {
      useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: true, refetch: vi.fn(), updatedAt: null }));
      const view = renderTab();
      expect(shown()).toBe('Explore');

      useRoutines.mockReturnValue(routinesAnswer({ routines: [push], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null }));
      view.rerender(
        <QueryClientProvider client={view.queryClient}>
          <MemoryRouter initialEntries={['/app/routines']}>
            <RoutinesTab />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(shown()).toBe('Routines');
    });

    // While the app starts, the list is whatever the device held (an empty one from before their first
    // routine, or none yet) with nothing in flight. That is not an answer, so Explore is not held on it.
    it('opens on Routines once the server answers, after starting on an empty restored list', () => {
      const tab = (client) => (
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/app/routines']}>
            <RoutinesTab />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>
      );
      const idle = { loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null };
      useRoutines.mockReturnValue(routinesAnswer({ ...idle, routines: [], fetchedAfterMount: false }));
      const view = renderTab();

      useRoutines.mockReturnValue(routinesAnswer({ ...idle, routines: [push], fetchedAfterMount: true }));
      view.rerender(tab(view.queryClient));
      expect(shown()).toBe('Routines');
    });

    // Once the server has said they have none, Explore stays put when a routine turns up.
    it('stays on Explore once the server has said they have none', () => {
      const idle = { loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null, fetchedAfterMount: true };
      useRoutines.mockReturnValue(routinesAnswer({ ...idle, routines: [] }));
      const view = renderTab();
      expect(shown()).toBe('Explore');

      useRoutines.mockReturnValue(routinesAnswer({ ...idle, routines: [push] }));
      view.rerender(
        <QueryClientProvider client={view.queryClient}>
          <MemoryRouter initialEntries={['/app/routines']}>
            <RoutinesTab />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(shown()).toBe('Explore');
    });

    // The gallery arriving after their (empty) list adds the switch but never swaps the screen: a
    // tap on New routine must not land on Explore.
    it('stays on Routines when the gallery arrives after the list was shown', () => {
      // Their list is restored and still being asked again when the gallery lands (a reload).
      useGallery.mockReturnValue({ creator: null, routines: [] });
      useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: true, refetch: vi.fn(), updatedAt: null }));
      const view = renderTab();
      expect(screen.getByRole('button', { name: 'New routine' })).toBeInTheDocument();

      useGallery.mockReturnValue({ creator: null, routines: [gallery] });
      view.rerender(
        <QueryClientProvider client={view.queryClient}>
          <MemoryRouter initialEntries={['/app/routines']}>
            <RoutinesTab />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(shown()).toBe('Routines');
      expect(screen.getByRole('button', { name: 'New routine' })).toBeInTheDocument();
    });

    // Cancel keeps a new routine as a draft for this list (N20). With none of their own yet, landing
    // on Explore hid the very card that offers it back.
    it('opens on Routines while a new routine is waiting, with its Unsaved changes card', () => {
      useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: null }));
      const draft = setDraftName(draftFromRoutine(null), 'Leg day');
      renderTab(draft);
      expect(shown()).toBe('Routines');
      expect(screen.getByRole('region', { name: 'Unsaved routine' })).toHaveTextContent('Leg day');
    });
  });

  // Nate, 2026-12-30: "It would make room to explain what a routine is and what a program is ... make them look the
  // same with a search, sort, and add button".
  describe('a tab each for routines and programs', () => {
    const program = (id, name, mine = null) => ({
      id, name, timesAround: 1, people: [7], mine, workouts: [{ id: id * 10, week: 1, routineId: 1, name: 'Push day' }],
    });
    const started = { trainingDays: null, entries: [], startedAt: '2026-12-20T10:00:00Z', endedAt: null };
    const tab = (name) => fireEvent.click(within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name }));
    const shown = () => screen.getAllByRole('button', { pressed: true })[0].textContent;
    beforeEach(() => {
      useAuth.mockReturnValue({ account: { earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Sam' }] });
      listPrograms.mockResolvedValue([]);
      window.scrollTo = vi.fn();
    });
    afterEach(() => sessionStorage.clear());

    it('says what each is, and + makes that kind straight away', async () => {
      listPrograms.mockResolvedValue([program(3, 'Strong Start')]);
      const first = renderTab();
      await screen.findByText('A routine is one workout, ready to start.');
      expect(shown()).toBe('Routines');
      expect(screen.getByRole('button', { name: /^Sort: / })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'New routine' }));
      expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/new');
      first.unmount();

      renderTab();
      tab('Programs');
      expect(screen.getByText('A program is a series of routines, week by week.')).toBeInTheDocument();
      expect(await screen.findByRole('searchbox', { name: 'Search programs' })).toHaveAttribute('placeholder', 'Search 1 program');
      expect(screen.getByRole('button', { name: 'Sort: In progress first' })).toBeInTheDocument();
      expect(screen.queryByTestId('routine-card')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'New program' }));
      expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/program/new');
    });

    it('opens on Programs while one is under way, and stays where they left it', async () => {
      listPrograms.mockResolvedValue([program(3, 'Strong Start', started)]);
      const first = renderTab();
      await waitFor(() => expect(shown()).toBe('Programs'));
      expect(await screen.findByRole('button', { name: 'Start Push day' })).toBeInTheDocument();
      tab('Routines');
      first.unmount();
      renderTab();
      expect(shown()).toBe('Routines');
    });

    it('an empty one explains itself, and offers New and Explore', async () => {
      useGallery.mockReturnValue({ creator: { key: 'huddle', name: 'Huddle' }, routines: [{ code: 'QuIcK12345', name: 'Huddle Quick Start', exercises: [] }], programs: [] });
      renderTab();
      tab('Programs');
      expect(await screen.findByText('No programs yet.')).toBeInTheDocument();
      expect(screen.getAllByText('A program is a series of routines, week by week.')).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'New program' })).toHaveClass('btn-primary');
      fireEvent.click(screen.getByRole('button', { name: 'Explore programs' }));
      expect(shown()).toBe('Explore');
      useGallery.mockReturnValue({ creator: null, routines: [] });
    });
  });

  // Nate, 2026-12-29: "When I'm on explore and I refresh, it takes me back to my routines."
  describe('the view somebody picked', () => {
    const gallery = { code: 'QuIcK12345', name: 'Huddle Quick Start', sharedBy: 'Huddle', exercises: [] };
    const here = { creator: { key: 'huddle', name: 'Huddle' }, routines: [gallery], programs: [] };
    beforeEach(() => useGallery.mockReturnValue(here));
    afterEach(() => useGallery.mockReturnValue({ creator: null, routines: [] }));

    // A browser's own history, so that closing the page and opening it again on the same entry is a refresh.
    function open() {
      return renderWithQuery(
        <BrowserRouter>
          <Routes>
            <Route path="/app/routines" element={<RoutinesTab />} />
            <Route path="/app/shared/:code" element={<Return />} />
          </Routes>
          <Link to="/app/routines">Routines tab</Link>
        </BrowserRouter>,
      );
    }
    function Return() {
      const navigate = useNavigate();
      return <button onClick={() => navigate(-1)}>Back</button>;
    }
    const pick = (name) => fireEvent.click(screen.getByRole('button', { name }));
    const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent);

    beforeEach(() => window.history.replaceState(null, '', '/app/routines'));
    afterEach(() => {
      window.history.replaceState(null, '', '/');
      sessionStorage.clear();
    });

    it('is still there after a refresh, for the person who picked it', () => {
      const first = open();
      pick('Explore');
      first.unmount();
      const second = open();
      expect(pressed()).toEqual(['Explore']);
      second.unmount();

      useAppState.mockReturnValue({ ...useAppState(), activePersonId: 99 });
      open();
      expect(pressed()).toEqual(['Routines']);
    });

    it('is there from the first frame, before the gallery is read back, and never for a read that cannot finish', () => {
      open().unmount();
      const first = open();
      pick('Explore');
      first.unmount();

      useGallery.mockReturnValue({ creator: null, routines: [], arriving: true });
      const second = open();
      expect(pressed()).toEqual(['Explore']);
      expect(screen.getByTestId('explore-waiting')).toBeInTheDocument();
      second.unmount();

      useGallery.mockReturnValue({ creator: null, routines: [], arriving: false });
      open();
      expect(screen.getByRole('button', { name: 'New routine' })).toBeInTheDocument();
    });

    // Nate, 2026-12-30: whatever they picked stays while Huddle is open, and is forgotten once it is closed.
    it('is where Back from a card and the Routines tab come to, until Huddle is closed', async () => {
      const first = open();
      pick('Explore');
      pick('Huddle Quick Start');
      pick('Back');
      await waitFor(() => expect(pressed()).toEqual(['Explore']));
      fireEvent.click(screen.getByRole('link', { name: 'Routines tab' }));
      expect(pressed()).toEqual(['Explore']);
      first.unmount();

      sessionStorage.clear();
      open();
      expect(pressed()).toEqual(['Routines']);
    });
  });

  it('New routine and Edit open the builder', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'New routine' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/new');
  });

  it('Edit opens that routine in the builder', () => {
    renderTab();
    fireEvent.click(openMenu('Pull day').getByRole('button', { name: 'Edit' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/2/edit');
  });

  it('shows no draft card for a draft with nothing changed', () => {
    renderTab(draftFromRoutine({ ...push, exercises: [{ exerciseId: 1 }] }));
    expect(screen.queryByRole('region', { name: 'Unsaved routine' })).not.toBeInTheDocument();
  });

  it('shows unsaved changes with Continue, which is not gated', () => {
    renderTab(setDraftName(draftFromRoutine(push), 'Push day v2'));
    const card = screen.getByRole('region', { name: 'Unsaved routine' });
    expect(card).toHaveTextContent('Unsaved changes');
    expect(card).toHaveTextContent('Push day v2');

    act(() => onlineManager.setOnline(false));
    const cont = screen.getByRole('button', { name: 'Continue: Push day v2' });
    expect(cont).not.toBeDisabled();
    fireEvent.click(cont);
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/1/edit');
  });

  // Lower test pass, Dec 4: New routine quietly reopened a days-old unsaved new routine.
  it('New routine over an unsaved new routine asks before starting fresh', () => {
    renderTab(appendExercises(draftFromRoutine(null), [4]));
    fireEvent.click(screen.getByRole('button', { name: 'New routine' }));
    expect(openConfirm).toHaveBeenCalledWith('Your unsaved changes will be lost.', expect.any(Function), {
      title: 'Discard changes?',
      confirmLabel: 'Discard',
    });
    expect(screen.getByTestId('where')).not.toHaveTextContent('/app/routines/new');
    act(() => openConfirm.mock.calls[0][1]());
    expect(clearRoutineDraft).toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/new');
  });

  it('calls an unnamed new draft "New routine"', () => {
    renderTab(appendExercises(draftFromRoutine(null), [4]));
    fireEvent.click(screen.getByRole('button', { name: 'Continue: New routine' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/new');
  });

  it('Discard asks first, then clears the draft', () => {
    renderTab(setDraftName(draftFromRoutine(push), 'Push day v2'));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(openConfirm).toHaveBeenCalledWith('Your unsaved changes to Push day v2 will be lost.', expect.any(Function), {
      title: 'Discard changes?',
      confirmLabel: 'Discard',
    });
    expect(clearRoutineDraft).not.toHaveBeenCalled();
    openConfirm.mock.calls[0][1]();
    expect(clearRoutineDraft).toHaveBeenCalled();
  });

  it('asks before opening another routine over unsaved changes', () => {
    renderTab(setDraftName(draftFromRoutine(push), 'Push day v2'));
    fireEvent.click(openMenu('Pull day').getByRole('button', { name: 'Edit' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines');
    expect(screen.getByTestId('where')).not.toHaveTextContent('/edit');

    act(() => openConfirm.mock.calls[0][1]());
    expect(clearRoutineDraft).toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/2/edit');
  });

  it('carries straight on when the same routine is opened again', () => {
    renderTab(setDraftName(draftFromRoutine(push), 'Push day v2'));
    fireEvent.click(openMenu('Push day').getByRole('button', { name: 'Edit' }));
    expect(openConfirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/1/edit');
  });

  // Nate, 2027-01-01: a second one was hidden behind Copy to…, then your own name.
  it('Duplicate puts a second one in this list; Copy to… is for other people, so not with nobody else', async () => {
    renderTab();
    const menu = openMenu('Push day');
    expect(menu.queryByRole('button', { name: 'Copy to…' })).toBeNull();
    fireEvent.click(menu.getByRole('button', { name: 'Duplicate' }));
    await waitFor(() => expect(copyRoutine).toHaveBeenCalledWith(7, 1, [7]));
  });
});

// Phase 2a: family routines are in the one list, in the server's order (each person's own), with a
// Family tag on the row (Nate, Dec 6: no Family group); a routine somebody else manages
// offers no Edit or Delete, and Set targets only where targets are shown: early access, on a timed
// routine (routineDraft.js#showsTargets).
describe('RoutinesTab family routines', () => {
  const familyNight = {
    id: 12,
    name: 'Family Night',
    family: true,
    editable: false,
    managedByName: 'Nate',
    exercises: [{ exerciseId: 1, exerciseName: 'Bench Press' }],
  };
  const legs = { id: 2, name: 'Legs', exercises: [{ exerciseId: 2, exerciseName: 'Squat' }] };

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useAppState.mockReturnValue({ activePersonId: 7, startRoutine: vi.fn(), setRoutineSort: vi.fn() });
    useAuth.mockReturnValue({
      account: { earlyAccess: ['family_routines'] },
      people: [{ id: 7, name: 'Sam' }, { id: 5, name: 'Nate' }],
      membership: { accountRole: 'MEMBER', personId: 7 },
    });
    useUI.mockReturnValue({ openConfirm: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    usePersonExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [familyNight, routine, legs],
      loading: false,
      isFetching: false,
      refetch: vi.fn(),
      updatedAt: 1,
    }));
  });

  it('lists everything in the server order, marking the family routine with a tag and no group headers', () => {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [routine, familyNight, legs],
      loading: false,
      isFetching: false,
      refetch: vi.fn(),
      updatedAt: 1,
    }));
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    const text = document.body.textContent;
    expect(text.indexOf('Push day')).toBeLessThan(text.indexOf('Family Night'));
    expect(text.indexOf('Family Night')).toBeLessThan(text.indexOf('Legs'));
    // One tag, on the family routine's card, and no group labels.
    const tags = cardTags('Family');
    expect(tags).toHaveLength(1);
    expect(tags[0].closest('[data-testid="routine-card"]')).toHaveTextContent('Family Night');
    expect(screen.queryByText('Your routines')).not.toBeInTheDocument();
    expect(document.querySelector('.routines-group-label')).toBeNull();
    expect(screen.getByText('Managed by Nate')).toBeInTheDocument();
  });

  // A trainer's clients are not a family (Nate, Dec 13): the tag uses the account's word.
  it('tags it "Group" on Pro', () => {
    useAuth.mockReturnValue({
      account: { earlyAccess: ['family_routines'], vocab: { member: 'client', group: 'group' } },
      people: [{ id: 7, name: 'Sam' }, { id: 5, name: 'Nate' }],
      membership: { accountRole: 'MEMBER', personId: 7 },
    });
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    const tags = cardTags('Group');
    expect(tags).toHaveLength(1);
    expect(tags[0].closest('[data-testid="routine-card"]')).toHaveTextContent('Family Night');
    expect(screen.queryByText('Family', { exact: true })).not.toBeInTheDocument();
  });

  it('a routine somebody else manages offers Set targets in place of Edit, and no Delete', () => {
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    let menu = openMenu('Family Night');
    expect(menu.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(menu.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(menu.getByRole('button', { name: 'Set targets' })).toBeInTheDocument();
    expect(menu.getByRole('button', { name: 'Duplicate' })).toBeInTheDocument();
    expect(menu.getByRole('button', { name: 'View progress' })).toBeInTheDocument();
    closeSheet();
    menu = openMenu('Legs');
    expect(menu.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(menu.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('without early access a locked routine offers nothing to change', () => {
    useAuth.mockReturnValue({ account: {}, people: [{ id: 7, name: 'Sam' }], membership: { personId: 7 } });
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    const menu = openMenu('Family Night');
    expect(menu.queryByRole('button', { name: 'Set targets' })).not.toBeInTheDocument();
    expect(menu.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    closeSheet();
    expect(openMenu('Legs').getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('reordering arranges the whole list, family routines included, and keeps their tag', async () => {
    reorderRoutines.mockResolvedValue([]);
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    openSort();
    fireEvent.click(screen.getByRole('button', { name: 'Reorder routines' }));
    const grips = screen.getAllByRole('button', { name: /^Reorder: / });
    expect(grips.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Reorder: Family Night (1 of 3)',
      'Reorder: Push day (2 of 3)',
      'Reorder: Legs (3 of 3)',
    ]);
    expect(screen.getByText('Family', { exact: true })).toBeInTheDocument();
    // A family routine somebody else manages moves like any other: the place is this person's own.
    fireEvent.keyDown(grips[0], { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Family Night (2 of 3)' }), { key: 'ArrowDown' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Done' })));
    expect(reorderRoutines).toHaveBeenCalledWith(7, [1, 2, 12]);
  });
});

// Phase 6: a family routine running on someone else's phone can be joined from its card.
describe('RoutinesTab Join', () => {
  const familyNight = { id: 12, name: 'Family Night', family: true, exercises: [{ exerciseId: 1, exerciseName: 'Bench Press' }] };

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useAppState.mockReturnValue({ activePersonId: 7, startRoutine: vi.fn(), setRoutineSort: vi.fn() });
    useAuth.mockReturnValue({ account: { earlyAccess: ['family_routines'] }, people: [{ id: 7, name: 'Sam' }, { id: 5, name: 'Nate' }] });
    useUI.mockReturnValue({ openConfirm: vi.fn() });
    useExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    usePersonExercises.mockReturnValue({ exercises: [], refetch: vi.fn() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [familyNight, routine], loading: false, isFetching: false, refetch: vi.fn(), updatedAt: 1 }));
  });

  function Where() {
    return <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
  }

  it('offers Join on the routine someone else is running, and opens its follow page as the person on screen', async () => {
    listLiveRoutineGroups.mockResolvedValue([
      { groupKey: 'g-1', routineId: 12, routineName: 'Family Night', starterName: 'Nate', startedByYou: false },
    ]);
    renderWithQuery(
      <MemoryRouter>
        <RoutinesTab />
        <Where />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Nate is doing this now')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Join/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Join Nate on their phone' }));
    expect(screen.getByTestId('where').textContent).toBe('/app/follow/g-1?person=7');
  });

  it('offers nothing for a routine this login is running itself, or with nothing running', async () => {
    listLiveRoutineGroups.mockResolvedValue([
      { groupKey: 'g-2', routineId: 12, routineName: 'Family Night', starterName: 'Sam', startedByYou: true },
    ]);
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    await waitFor(() => expect(listLiveRoutineGroups).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /^Join/ })).toBeNull();
  });

  // Its Start starts the program's own copy, so while that is under way the card goes back to it (2.7's end user test).
  it('offers Open on a listed routine whose program version is under way', () => {
    useAppState.mockReturnValue({
      activePersonId: 7, startRoutine: vi.fn(), setRoutineSort: vi.fn(), activeRoutineId: 40, routineIndex: 0,
      routineLoggedSteps: [0], routineRun: { startedAt: new Date().toISOString() }, activeRoutinesByPerson: {},
    });
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [routine, { ...routine, id: 2, name: 'Pull day' }],
      everyRoutine: [routine, { ...routine, id: 40, programId: 3, listedRoutineId: 1 }],
      loading: false, isFetching: false, refetch: vi.fn(),
    }));
    renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
    expect(startButtons().map((b) => b.getAttribute('aria-label'))).toEqual(['Start Pull day']);
    expect(screen.getByText('You’re doing this now').closest('[data-testid="routine-card"]')).toBe(cardNamed('Push day'));
  });

  // The routine this phone is already in (joined, or started here): open it, never Join it again or
  // start it over (Duet, Dec 16).
  it('offers Open in place of Join and Start for the routine in this phone\'s player', async () => {
    const openPlayer = vi.fn();
    mockTimedPlay = { run: { routineId: 12 }, inReview: false, includes: (id) => id === 7, openPlayer };
    listLiveRoutineGroups.mockResolvedValue([
      { groupKey: 'g-1', routineId: 12, routineName: 'Family Night', starterName: 'Nate', startedByYou: false },
    ]);
    try {
      renderWithQuery(<MemoryRouter><RoutinesTab /></MemoryRouter>);
      await waitFor(() => expect(listLiveRoutineGroups).toHaveBeenCalled());
      expect(screen.getByText('You’re doing this now')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Join/ })).toBeNull();
      // No Start on the routine in the player (it would start it over); the other starts as before.
      expect(startButtons().map((b) => b.getAttribute('aria-label'))).toEqual(['Start Push day']);
      fireEvent.click(screen.getByRole('button', { name: 'Open Family Night in the player' }));
      expect(openPlayer).toHaveBeenCalled();
    } finally {
      mockTimedPlay = null;
    }
  });
});
