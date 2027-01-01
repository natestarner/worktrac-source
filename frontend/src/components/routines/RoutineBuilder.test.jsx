import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readRoutinesViews } from '../../lib/routinesView';
import RoutineBuilder from './RoutineBuilder';
import { __routineStore } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useExercises } from '../../hooks/useExercises';
import { usePersonExercises } from '../../hooks/usePersonExercises';
import { useHistory } from '../../hooks/useHistory';
import { createRoutine, listRoutines, saveRoutineTargets, updateRoutine } from '../../api/routines';
import { appendExercises, draftFromRoutine, setDraftName } from './routineDraft';
import { facts } from '../../test/facts';

// The REAL reducer behind a tiny store, so every change goes through the same code the app runs
// (UPDATE_ROUTINE_DRAFT applying a function to the current draft), with none of the provider's
// auth and persistence around it.
vi.mock('@tanstack/react-query', async (importOriginal) => ({ ...(await importOriginal()), useQueryClient: () => ({ getQueryData: (key) => cachedLists.get(key[1]), getMutationCache: () => ({ getAll: () => [] }), invalidateQueries }) }));
const cachedLists = new Map();
const invalidateQueries = vi.fn();
vi.mock('../../context/AppStateContext', async (importOriginal) => {
  const actual = await importOriginal();
  const { useSyncExternalStore } = await import('react');
  const PERSON = 7;
  let state;
  const listeners = new Set();
  const dispatch = (action) => {
    state = actual.reducer(state, action);
    listeners.forEach((l) => l());
  };
  const subscribe = (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  const actions = {
    setRoutineDraft: (draft) => dispatch({ type: 'SET_ROUTINE_DRAFT', draft }),
    updateRoutineDraft: (fn) => dispatch({ type: 'UPDATE_ROUTINE_DRAFT', fn }),
    clearRoutineDraft: () => dispatch({ type: 'CLEAR_ROUTINE_DRAFT' }),
  };
  const __routineStore = {
    reset(draft = null) {
      state = actual.reducer(actual.initialState, { type: 'SELECT_PERSON', personId: PERSON });
      if (draft) state = actual.reducer(state, { type: 'SET_ROUTINE_DRAFT', draft });
    },
    draft: () => state.byPerson[PERSON].routineDraft,
  };
  function useAppState() {
    const s = useSyncExternalStore(subscribe, () => state);
    return { activePersonId: PERSON, routineDraft: s.byPerson[PERSON].routineDraft, ...actions };
  }
  return { ...actual, useAppState, __routineStore };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));
vi.mock('../../hooks/usePrograms', () => ({ refreshProgramLists: vi.fn(), usePrograms: () => ({ programs: mockPrograms }) }));
let mockPrograms = [];
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../hooks/usePersonExercises', () => ({ usePersonExercises: vi.fn() }));
vi.mock('../../hooks/useTags', () => ({ useTags: () => ({ tags: householdTags }) }));
let householdTags = [];
vi.mock('../../hooks/useHistory', () => ({ useHistory: vi.fn() }));
vi.mock('../../api/routines', () => ({ listRoutines: vi.fn(), createRoutine: vi.fn(), updateRoutine: vi.fn(), saveRoutineTargets: vi.fn() }));
// The gate itself is useGatedMutation's own test; here a save just runs, and a failure is swallowed
// the way the real one swallows it (after its toast).
vi.mock('../../hooks/useGatedMutation', () => ({
  useGatedMutation: () => ({
    run: (fn) => async (...args) => {
      try {
        return await fn(...args);
      } catch {
        return undefined;
      }
    },
  }),
}));
vi.mock('../exercise/ExercisePreview', () => ({
  ExercisePreviewSheet: ({ exerciseName, onClose }) => (
    <div role="dialog" aria-label={`About ${exerciseName}`}>
      <button onClick={onClose}>Close</button>
    </div>
  ),
}));

const catalog = [
  { id: 1, name: 'Barbell Bench Press', primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] },
  { id: 2, name: 'Barbell Back Squat', primaryMuscles: ['quads'], secondaryMuscles: ['glutes'] },
  { id: 3, name: 'Dumbbell Curl', primaryMuscles: ['biceps'], secondaryMuscles: [] },
  { id: 4, name: 'Cable Row', primaryMuscles: ['upper_back'], secondaryMuscles: [], imageKey: 'cable-row' },
];
const push = {
  id: 9,
  name: 'Push day',
  exercises: [
    { exerciseId: 1, exerciseName: 'Barbell Bench Press', targetWeight: 185, targetReps: 5, targetUnit: 'kg' },
    { exerciseId: 3, exerciseName: 'Dumbbell Curl' },
  ],
};

let openConfirm;
let showToast;

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderAt(path, state) {
  const builder = <RoutineBuilder />;
  return render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Routes>
        <Route path="/app/routines" element={<div>Routines list</div>} />
        <Route path="/app/log" element={<div>Log page</div>} />
        <Route path="/app/routines/new" element={builder} />
        <Route path="/app/routines/new/add" element={builder} />
        <Route path="/app/routines/:routineId/edit" element={builder} />
        <Route path="/app/routines/:routineId/edit/add" element={builder} />
      </Routes>
      <Where />
      <Link to="/app/log">Log tab</Link>
    </MemoryRouter>,
  );
}

const builder = () => screen.getByRole('region', { name: 'Routine builder' });
const stepNames = () =>
  screen.queryAllByRole('button', { name: /^Reorder: / }).map((b) => b.getAttribute('aria-label').replace(/^Reorder: (.*) \(\d+ of \d+\)$/, '$1'));

beforeEach(() => {
  vi.clearAllMocks();
  __routineStore.reset();
  openConfirm = vi.fn();
  showToast = vi.fn();
  useAuth.mockReturnValue({ account: { defaultUnit: 'lb' } });
  useUI.mockReturnValue({ openConfirm, showToast });
  useRoutines.mockReturnValue(routinesAnswer({ routines: [push], loading: false, refetch: vi.fn() }));
  useExercises.mockReturnValue({ exercises: catalog, loading: false, unavailable: false, refetch: vi.fn() });
  usePersonExercises.mockReturnValue({ exercises: [{ id: 4, name: 'Cable Row', isFavorite: true }], refetch: vi.fn() });
  useHistory.mockReturnValue({ history: [] });
  householdTags = [];
  createRoutine.mockResolvedValue({ id: 10 });
  updateRoutine.mockResolvedValue({ id: 9 });
  listRoutines.mockResolvedValue([]);
});

describe('RoutineBuilder: starting', () => {
  it('starts a new routine empty', () => {
    renderAt('/app/routines/new');
    expect(within(builder()).getByRole('heading', { name: 'New routine' })).toBeInTheDocument();
    expect(screen.getByLabelText('Routine name')).toHaveValue('');
    expect(screen.getByText('No exercises yet. Add some below.')).toBeInTheDocument();
    expect(__routineStore.draft()).toMatchObject({ routineId: null, name: '', rows: [] });
  });

  it('starts an edit from the saved routine, a repeated exercise included', () => {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [{ ...push, exercises: [...push.exercises, { exerciseId: 1 }] }],
      loading: false,
      refetch: vi.fn(),
    }));
    renderAt('/app/routines/9/edit');
    expect(screen.getByRole('heading', { name: 'Edit routine' })).toBeInTheDocument();
    expect(screen.getByLabelText('Routine name')).toHaveValue('Push day');
    expect(stepNames()).toEqual(['Barbell Bench Press', 'Dumbbell Curl', 'Barbell Bench Press']);
  });

  it('carries on with a draft already on this device instead of starting over', () => {
    __routineStore.reset(setDraftName(draftFromRoutine(push), 'Push day v2'));
    renderAt('/app/routines/9/edit');
    expect(screen.getByLabelText('Routine name')).toHaveValue('Push day v2');
  });

  it('goes back to a draft with changes for another routine rather than replacing it', () => {
    __routineStore.reset(setDraftName(draftFromRoutine(null), 'Legs'));
    renderAt('/app/routines/9/edit');
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/new');
    expect(screen.getByLabelText('Routine name')).toHaveValue('Legs');
  });

  it('says so when the routine being edited is not there', () => {
    renderAt('/app/routines/404/edit');
    expect(screen.getByText(/couldn.t find that routine/)).toBeInTheDocument();
  });

  it('says whose routines it looked in when the household has more than one person (Duet, Dec 11)', () => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: [{ id: 7, name: 'Max' }, { id: 5, name: 'Nate' }] });
    renderAt('/app/routines/404/edit');
    expect(screen.getByText('That routine isn’t in Max’s routines. It may be someone else’s, or it may have been deleted.')).toBeInTheDocument();
  });

  it('ignores a stored draft it cannot read', () => {
    __routineStore.reset({ rows: 'nonsense' });
    renderAt('/app/routines/new');
    expect(screen.getByLabelText('Routine name')).toHaveValue('');
  });
});

describe('RoutineBuilder: steps', () => {
  beforeEach(() => {
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), 'Mix'), [1, 2, 1]));
  });

  // Remove lives in the step's sheet (hand-off decision 11), and an Undo toast puts it back.
  it('removes only the copy whose Remove was tapped, and Undo puts it back where it was', () => {
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 3)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Barbell Bench Press (1 of 3)' }));
    expect(stepNames()).toEqual(['Barbell Back Squat', 'Barbell Bench Press']);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('Removed Barbell Bench Press', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    act(() => showToast.mock.calls.at(-1)[1].action.onClick());
    expect(stepNames()).toEqual(['Barbell Bench Press', 'Barbell Back Squat', 'Barbell Bench Press']);
  });

  it('reorders one occurrence without disturbing its twin, with the grip’s arrow keys, and says so', () => {
    renderAt('/app/routines/new');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Barbell Bench Press (3 of 3)' }), { key: 'ArrowUp' });
    expect(stepNames()).toEqual(['Barbell Bench Press', 'Barbell Bench Press', 'Barbell Back Squat']);
    expect(screen.getByText('Barbell Bench Press moved to step 2 of 3.')).toBeInTheDocument();
  });

  it('ignores an arrow key that would move a step off either end', () => {
    renderAt('/app/routines/new');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Barbell Bench Press (1 of 3)' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Barbell Bench Press (3 of 3)' }), { key: 'ArrowDown' });
    expect(stepNames()).toEqual(['Barbell Bench Press', 'Barbell Back Squat', 'Barbell Bench Press']);
  });

  it('opens a step for its muscles and the exercise’s About sheet', () => {
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Back Squat (2 of 3)' }));
    const sheet = screen.getByRole('dialog', { name: 'Barbell Back Squat' });
    expect(within(sheet).getByText('Step 2 of 3')).toBeInTheDocument();
    expect(within(sheet).getByText('Quads, Glutes')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'About this exercise' }));
    expect(screen.getByRole('dialog', { name: 'About Barbell Back Squat' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1));
    expect(stepNames()).toHaveLength(3);
  });
});

// Each step shows the exercise's picture. A library exercise the person has favorited or logged is
// in BOTH lists, and their own row (PersonExerciseDto) has no picture and no muscles: the catalog
// row must be the one used, or both go blank. An exercise only in their own list (just created)
// still gets a row, with the dumbbell placeholder.
describe('RoutineBuilder: step pictures', () => {
  beforeEach(() => {
    usePersonExercises.mockReturnValue({
      exercises: [
        { id: 4, name: 'Cable Row', isFavorite: true },
        { id: 50, name: 'Zorp Sled Push', isFavorite: false },
      ],
      refetch: vi.fn(),
    });
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), 'Pull'), [4, 50]));
  });

  const pictureIn = (stepName) =>
    screen.getByRole('button', { name: `Reorder: ${stepName}` }).closest('li').querySelector('.exercise-thumb');

  it('draws the library picture and muscles for an exercise that is also in the person’s own list', () => {
    renderAt('/app/routines/new');
    const picture = pictureIn('Cable Row (1 of 2)');
    expect(picture).toHaveAttribute('data-thumb', 'image');
    expect(picture.querySelector('img').getAttribute('src')).toMatch(/exercise-images\/cable-row\.webp$/);
    fireEvent.click(screen.getByRole('button', { name: 'Details: Cable Row (1 of 2)' }));
    expect(screen.getByText('Upper back')).toBeInTheDocument();
  });

  it('draws the placeholder for an exercise with no picture, and the picture never names the row', () => {
    renderAt('/app/routines/new');
    const picture = pictureIn('Zorp Sled Push (2 of 2)');
    expect(picture).toHaveAttribute('data-thumb', 'placeholder');
    expect(picture).toHaveAttribute('aria-hidden', 'true');
    expect(stepNames()).toEqual(['Cable Row', 'Zorp Sled Push']);
  });
});

describe('RoutineBuilder: saving', () => {
  it('refuses a blank name, says why and focuses the field', async () => {
    __routineStore.reset(appendExercises(draftFromRoutine(null), [1]));
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));
    expect(await screen.findByText('Give this routine a name.')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText('Routine name'));
    expect(createRoutine).not.toHaveBeenCalled();
  });

  it('refuses a routine with no exercises, without taking the focus', async () => {
    __routineStore.reset(setDraftName(draftFromRoutine(null), 'Legs'));
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));
    expect(await screen.findByText('Add at least one exercise.')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(screen.getByLabelText('Routine name'));
    expect(createRoutine).not.toHaveBeenCalled();
  });

  it('creates a routine once per occurrence, in order, then clears the draft and goes to the list', async () => {
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), '  Legs '), [2, 1, 2]));
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));
    await waitFor(() => expect(createRoutine).toHaveBeenCalled());
    const [personId, request] = createRoutine.mock.calls[0];
    expect(personId).toBe(7);
    expect(request.name).toBe('Legs');
    expect(request.exercises.map((e) => e.exerciseId)).toEqual([2, 1, 2]);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/app/routines'));
    expect(await screen.findByText('Routines list')).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith('Routine saved');
    expect(__routineStore.draft()).toBeNull();
    expect(readRoutinesViews()[7]).toBe('mine'); // not on Explore or Programs, where the new one isn't
  });

  it('sends back the targets a routine already had, in the unit they were written in', async () => {
    renderAt('/app/routines/9/edit');
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Push day 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    const [, id, request] = updateRoutine.mock.calls[0];
    expect(id).toBe(9);
    expect(request.exercises[0]).toMatchObject({ exerciseId: 1, targetWeight: 185, targetReps: 5, targetUnit: 'kg' });
    expect(request.exercises[1]).toMatchObject({ exerciseId: 3, targetWeight: null, targetReps: null, targetUnit: null });
  });

  // 2.7's end user test, TMR-F7: two units in one plan read as one.
  it('shows a target in the household’s unit, in the row and in its box', () => {
    renderAt('/app/routines/9/edit');
    expect(screen.getByText('408 lb × 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Details: Barbell Bench Press/ }));
    expect(screen.getByLabelText('Target weight: Barbell Bench Press (1 of 2)')).toHaveValue('408');
  });

  it('does not pull the person back to the list when they left before the save landed', async () => {
    let land;
    createRoutine.mockReturnValue(new Promise((resolve) => (land = resolve)));
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), 'Legs'), [2]));
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));
    await waitFor(() => expect(createRoutine).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('link', { name: 'Log tab' }));
    expect(screen.getByText('Log page')).toBeInTheDocument();

    await act(async () => land({ id: 10 }));
    expect(showToast).toHaveBeenCalledWith('Routine saved');
    expect(screen.getByTestId('where')).toHaveTextContent('/app/log');
    expect(__routineStore.draft()).toBeNull();
  });

  // Edited on two devices, the later save quietly undid the earlier one (2.6 test, RTN-F9).
  it('asks before saving over what another device changed meanwhile', async () => {
    listRoutines.mockResolvedValue([{ ...push, exercises: [push.exercises[0], { ...push.exercises[1], note: 'Slowly' }] }]);
    renderAt('/app/routines/9/edit');
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Push day v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(openConfirm).toHaveBeenCalledWith('This routine changed since you opened it. Saving yours replaces those changes.', expect.any(Function), expect.objectContaining({ title: 'Save yours anyway?' })));
    expect(updateRoutine).not.toHaveBeenCalled();
    await act(async () => openConfirm.mock.calls[0][1]());
    expect(updateRoutine.mock.calls[0][2].name).toBe('Push day v2');
  });

  // One that failed once saved over the next change without a word (Duet, 2027-01-01, R02).
  it('asks again after a save that failed', async () => {
    updateRoutine.mockRejectedValue(new Error('offline'));
    listRoutines.mockResolvedValue([push]);
    renderAt('/app/routines/9/edit');
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Push day v2' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalledTimes(1));
    listRoutines.mockResolvedValue([{ ...push, exercises: [push.exercises[0], { ...push.exercises[1], note: 'Slowly' }] }]);
    await waitFor(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' })); // once the first one's spinner is over
      expect(openConfirm).toHaveBeenCalledWith(expect.any(String), expect.any(Function), expect.objectContaining({ title: 'Save yours anyway?' }));
    });
    expect(updateRoutine).toHaveBeenCalledTimes(1);
  });

  it('saves without a question when nothing else changed it', async () => {
    listRoutines.mockResolvedValue([push]);
    renderAt('/app/routines/9/edit');
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Push day v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    expect(openConfirm).not.toHaveBeenCalled();
  });

  it('keeps the page and the draft when the save fails', async () => {
    updateRoutine.mockRejectedValue(new Error('offline'));
    renderAt('/app/routines/9/edit');
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Push day 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    expect(builder()).toBeInTheDocument();
    expect(__routineStore.draft().name).toBe('Push day 2');
  });
});

describe('RoutineBuilder: leaving', () => {
  // The top bar's Cancel (Duet loop 5, N20).
  it('leaves at once when nothing changed', () => {
    renderAt('/app/routines/9/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(openConfirm).not.toHaveBeenCalled();
    expect(screen.getByText('Routines list')).toBeInTheDocument();
  });

  // Cancel never asks and never throws work away (Duet loop 5, N20): the draft stays for the Routines
  // list's "Unsaved changes" card (Continue / Discard).
  it('with changes, leaves without asking and keeps the draft for the Routines list', () => {
    renderAt('/app/routines/9/edit');
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Push day 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(openConfirm).not.toHaveBeenCalled();
    expect(screen.getByText('Routines list')).toBeInTheDocument();
    expect(__routineStore.draft()).toMatchObject({ name: 'Push day 2' });
  });
});

describe('RoutineBuilder: adding exercises', () => {
  beforeEach(() => {
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), 'Mix'), [1]));
  });

  const picker = () => screen.getByRole('region', { name: 'Add exercises' });

  it('adds the exercises ticked, in the order ticked, after the ones already there', async () => {
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/new/add');

    const field = within(picker()).getByRole('textbox', { name: 'Search all exercises' });
    fireEvent.change(field, { target: { value: 'curl' } });
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Dumbbell Curl' }));
    fireEvent.change(field, { target: { value: 'squat' } });
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Barbell Back Squat' }));
    fireEvent.change(field, { target: { value: 'bench' } });
    // Already on the routine, and still offered: a routine may repeat an exercise.
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Barbell Bench Press' }));

    fireEvent.click(screen.getByRole('button', { name: 'Add 3 to the routine' }));
    expect(await screen.findByRole('region', { name: 'Routine builder' })).toBeInTheDocument();
    expect(stepNames()).toEqual(['Barbell Bench Press', 'Dumbbell Curl', 'Barbell Back Squat', 'Barbell Bench Press']);
  });

  it('starts a new search at the top of the list', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    renderAt('/app/routines/new/add');
    scrollTo.mockClear();
    window.scrollY = 900;
    fireEvent.change(within(picker()).getByRole('textbox', { name: 'Search all exercises' }), { target: { value: 'curl' } });
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    window.scrollY = 0;
    scrollTo.mockRestore();
  });

  it('marks each ticked exercise with its place, and unticks on a second tap', async () => {
    renderAt('/app/routines/new/add');
    const field = within(picker()).getByRole('textbox', { name: 'Search all exercises' });
    fireEvent.change(field, { target: { value: 'barbell' } });
    const squat = await within(picker()).findByRole('button', { name: 'Barbell Back Squat' });
    const bench = within(picker()).getByRole('button', { name: 'Barbell Bench Press' });
    fireEvent.click(squat);
    fireEvent.click(bench);
    expect(squat).toHaveAttribute('aria-pressed', 'true');
    expect(squat).toHaveTextContent('1');
    expect(bench).toHaveTextContent('2');
    fireEvent.click(squat);
    expect(squat).toHaveAttribute('aria-pressed', 'false');
    expect(bench).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: 'Add 1 to the routine' })).toBeInTheDocument();
  });

  // Duet, 2026-12-25: past 100 it was refused only at Save, in the server's words.
  it('stops at 100 exercises while picking, and says so', async () => {
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), 'Legs'), Array(99).fill(1)));
    renderAt('/app/routines/new/add');
    const field = within(picker()).getByRole('textbox', { name: 'Search all exercises' });
    fireEvent.change(field, { target: { value: 'barbell' } });
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Barbell Back Squat' }));
    expect(showToast).not.toHaveBeenCalled();

    const bench = within(picker()).getByRole('button', { name: 'Barbell Bench Press' });
    fireEvent.click(bench);
    expect(showToast).toHaveBeenCalledWith('A routine can have up to 100 exercises.');
    expect(bench).toHaveAttribute('aria-pressed', 'false');
    // Unticking is always allowed.
    fireEvent.click(within(picker()).getByRole('button', { name: 'Barbell Back Squat' }));
    expect(screen.queryByRole('button', { name: /^Add 1/ })).toBeNull();
  });

  it('says how many to remove when Duplicate took it past 100, and saves nothing', () => {
    __routineStore.reset(appendExercises(setDraftName(draftFromRoutine(null), 'Legs'), Array(102).fill(1)));
    renderAt('/app/routines/new');
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));
    expect(showToast).toHaveBeenCalledWith('A routine can have up to 100 exercises. Remove 2 to save it.');
    expect(createRoutine).not.toHaveBeenCalled();
  });

  it('the X clears the search and keeps the ticks', async () => {
    renderAt('/app/routines/new/add');
    const field = within(picker()).getByRole('textbox', { name: 'Search all exercises' });
    fireEvent.change(field, { target: { value: 'squat' } });
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Barbell Back Squat' }));
    fireEvent.click(within(picker()).getByRole('button', { name: 'Clear search' }));
    expect(field).toHaveValue('');
    expect(within(picker()).queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 1 to the routine' })).toBeInTheDocument();
  });

  it('Cancel adds nothing', async () => {
    renderAt('/app/routines/new/add');
    fireEvent.change(within(picker()).getByRole('textbox', { name: 'Search all exercises' }), { target: { value: 'curl' } });
    fireEvent.click(await within(picker()).findByRole('button', { name: 'Dumbbell Curl' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('region', { name: 'Routine builder' })).toBeInTheDocument();
    expect(stepNames()).toEqual(['Barbell Bench Press']);
  });

  it('Favorites shows the person’s favorites', async () => {
    renderAt('/app/routines/new/add');
    fireEvent.click(screen.getByRole('button', { name: 'Favorites' }));
    expect(await within(picker()).findByRole('button', { name: 'Cable Row' })).toBeInTheDocument();
    expect(within(picker()).queryByRole('button', { name: 'Dumbbell Curl' })).not.toBeInTheDocument();
  });

  it('Muscle narrows to a muscle group, by main muscle', async () => {
    renderAt('/app/routines/new/add');
    fireEvent.click(screen.getByRole('button', { name: 'Muscle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Legs' }));
    expect(await within(picker()).findByRole('button', { name: 'Barbell Back Squat' })).toBeInTheDocument();
    expect(within(picker()).queryByRole('button', { name: 'Barbell Bench Press' })).not.toBeInTheDocument();
  });

  it('Equipment narrows by the equipment in the name', async () => {
    renderAt('/app/routines/new/add');
    fireEvent.click(screen.getByRole('button', { name: 'Equipment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cable' }));
    expect(await within(picker()).findByRole('button', { name: 'Cable Row' })).toBeInTheDocument();
    expect(within(picker()).queryByRole('button', { name: 'Dumbbell Curl' })).not.toBeInTheDocument();
  });

  it('leads with the most recently logged, and Recent lists them newest first', async () => {
    const entry = (exerciseId) => ({ exerciseId, exerciseName: '', sets: [{ reps: 5 }] });
    useHistory.mockReturnValue({
      history: [
        { entries: [entry(3)] },
        { entries: [entry(2), entry(1)] },
        { entries: [entry(4), entry(3)] },
      ],
    });
    renderAt('/app/routines/new/add');
    // Nothing typed and no chip: the recent ones lead, above the whole library (so twice here).
    expect(await within(picker()).findAllByRole('button', { name: 'Dumbbell Curl' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'See all recent' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recent' }));
    const names = within(picker())
      .getAllByRole('button', { pressed: false })
      .map((b) => b.getAttribute('aria-label'))
      .filter((n) => catalog.some((c) => c.name === n));
    expect(names).toEqual(['Dumbbell Curl', 'Barbell Back Squat', 'Barbell Bench Press', 'Cable Row']);
  });

  it('says the library needs a connection when it has never been on this device', () => {
    useExercises.mockReturnValue({ exercises: [], loading: false, unavailable: true, refetch: vi.fn() });
    renderAt('/app/routines/new/add');
    expect(screen.getByText(/needs a connection the first time/)).toBeInTheDocument();
  });
});

// Phase 2a: the Family switch, the locked page for a family routine somebody else manages, and
// everyone's own targets. All of it only for a household with early access to family routines, and
// the targets only on a timed routine (routineDraft.js#showsTargets): Family Night is one.
describe('RoutineBuilder: family routines', () => {
  const household = [
    { id: 7, name: 'Sam' },
    { id: 5, name: 'Nate' },
  ];
  const familyNight = {
    id: 12,
    name: 'Family Night',
    family: true,
    editable: false,
    managedByName: 'Nate',
    routineType: 'timed',
    exercises: [
      { id: 51, exerciseId: 1, exerciseName: 'Barbell Bench Press', targetWeight: null, targetReps: 10, ownTarget: false, plan: { setCount: null, sets: [{ reps: 10, repsMax: null }] } },
      { id: 52, exerciseId: 3, exerciseName: 'Dumbbell Curl', targetWeight: 20, targetReps: 12, targetUnit: 'lb', ownTarget: true },
    ],
  };

  function withEarlyAccess(extra = {}) {
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb', earlyAccess: ['family_routines'], ...extra },
      people: household,
      membership: { accountRole: 'MEMBER', personId: 7 },
    });
  }

  beforeEach(() => {
    saveRoutineTargets.mockResolvedValue([]);
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, familyNight], loading: false, refetch: vi.fn() }));
  });

  it('offers nothing new to a household without early access', () => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: household });
    renderAt('/app/routines/9/edit');
    expect(screen.queryByRole('switch', { name: 'Family' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Timed' })).not.toBeInTheDocument();
  });

  it('the Family switch is saved with the routine', async () => {
    withEarlyAccess();
    renderAt('/app/routines/9/edit');
    fireEvent.click(screen.getByRole('switch', { name: 'Family' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    expect(updateRoutine.mock.calls[0][2].family).toBe(true);
  });

  it('no Family switch with one person, or where people cannot see each other', () => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb', earlyAccess: ['family_routines'] }, people: [household[0]] });
    const { unmount } = renderAt('/app/routines/new');
    expect(screen.queryByRole('switch', { name: 'Family' })).not.toBeInTheDocument();
    expect(screen.queryByText(/privacy set to Shared/)).not.toBeInTheDocument();
    unmount();
    __routineStore.reset();
    withEarlyAccess({ membersSeeEveryone: false, vocab: { member: 'client', group: 'group' } });
    renderAt('/app/routines/new');
    expect(screen.queryByRole('switch', { name: 'Group' })).not.toBeInTheDocument();
    // Saying why, rather than a switch silently missing (Duet, Dec 11), in the practice's words.
    expect(screen.getByText('Group routines need Client privacy set to Shared.')).toBeInTheDocument();
  });

  // A trainer's clients are not a family (Nate, Dec 13): on Pro the switch is "Group".
  it('names the switch in the account\u2019s words: Group on Pro', async () => {
    withEarlyAccess({ vocab: { account: 'practice', owner: 'trainer', member: 'client', manager: 'assistant', group: 'group' } });
    renderAt('/app/routines/9/edit');
    expect(screen.queryByRole('switch', { name: 'Family' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Group' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    expect(updateRoutine.mock.calls[0][2].family).toBe(true);
  });

  it('opens a family routine somebody else manages locked, saying who manages it', () => {
    withEarlyAccess();
    renderAt('/app/routines/12/edit');
    expect(within(builder()).getByRole('heading', { name: 'Family Night' })).toBeInTheDocument();
    expect(screen.getByText(/Nate manages this routine\./)).toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Family' })).not.toBeInTheDocument();
    expect(stepNames()).toEqual([]);
    expect(screen.queryByRole('button', { name: /^Remove: / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add exercises/ })).not.toBeInTheDocument();
  });

  // Targets are for timed routines (Nate, Dec 6): on a plain one, locked or not, the fields never
  // show, and a locked one has nothing to save.
  // Nate, 2027-01-01 ("This is good"): the boxes are there to be found, and it is obvious that nobody has to fill them in.
  it('says on a self-paced row that sets, weight and reps are optional, and has their boxes open', async () => {
    renderAt('/app/routines/9/edit');
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Details: Dumbbell Curl (2 of 2)' }));
    expect(screen.getByText('Sets, weight and reps are optional. Without them, Log fills in the weight and reps from last time.')).toBeInTheDocument();
    expect(screen.getAllByText('Sets, weight and reps (optional)').length).toBeGreaterThan(0);
    open();
    const group = () => screen.getByRole('group', { name: 'Your targets: Dumbbell Curl (2 of 2)' });
    expect(within(group()).getByText('Your targets (optional)')).toBeInTheDocument();
    expect(within(group()).getByRole('group', { name: 'Sets' })).toHaveTextContent('0');
    expect(screen.queryByRole('button', { name: 'Clear targets' })).not.toBeInTheDocument();
    // Before the alternatives, which fewer people want.
    expect(group().compareDocumentPosition(screen.getByRole('button', { name: /alternative/i })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Only looking changes nothing.
    expect(__routineStore.draft().rows[1]).toMatchObject({ targetWeight: null, targetReps: null });
    expect(__routineStore.draft().rows[1].targetSetCount ?? null).toBeNull();
    const box = (what) => within(group()).getByLabelText(`Target ${what}: Dumbbell Curl (2 of 2)`);
    fireEvent.change(box('weight'), { target: { value: '45' } });
    fireEvent.change(box('reps'), { target: { value: '12' } });
    fireEvent.click(within(group()).getByRole('button', { name: 'Fewer sets' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText(facts('2 sets · 45 lb × 12'))).toBeInTheDocument();
    open();
    fireEvent.click(screen.getByRole('switch', { name: 'Different weight and reps each set' }));
    fireEvent.change(box('weight, set 2'), { target: { value: '55' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('45×12, 55×12 lb')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    const set = (targetWeight) => ({ targetWeight, targetReps: 12, targetUnit: 'lb' });
    expect(updateRoutine.mock.calls[0][2].exercises[1]).toMatchObject({ ...set(45), targetSetCount: 2, targetSets: [set(45), set(55)] });
  });

  it('clears a target back to empty boxes', () => {
    renderAt('/app/routines/9/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Dumbbell Curl (2 of 2)' }));
    const group = screen.getByRole('group', { name: 'Your targets: Dumbbell Curl (2 of 2)' });
    fireEvent.change(within(group).getByLabelText(/^Target reps/), { target: { value: '12' } });
    // The first number typed is for three sets until they say how many.
    expect(within(group).getByRole('group', { name: 'Sets' })).toHaveTextContent('3');
    fireEvent.click(screen.getByRole('button', { name: 'Clear targets' }));
    expect(group).toHaveFocus();
    expect(within(group).getByLabelText(/^Target reps/)).toHaveValue('');
    expect(within(group).getByText('Your targets (optional)')).toBeInTheDocument();
  });

  it('clears a target on a timed routine too', () => {
    withEarlyAccess();
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, { ...familyNight, exercises: familyNight.exercises.map((e) => ({ ...e, plan: null })) }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getAllByRole('button', { name: /^Details: / })[0]);
    if (!screen.queryByRole('button', { name: 'Clear targets' })) fireEvent.click(screen.getByRole('button', { name: /^Add your targets/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear targets' }));
    expect(screen.getByRole('button', { name: /^Add your targets/ })).toHaveFocus();
  });

  it('says nothing about filling in from last time on a timed routine', () => {
    withEarlyAccess();
    renderAt('/app/routines/12/edit');
    expect(screen.queryByText(/optional/)).not.toBeInTheDocument();
  });

  it('somebody else’s self-paced routine takes your own targets, with nothing of theirs in them', async () => {
    withEarlyAccess();
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, { ...familyNight, routineType: 'standard', exercises: familyNight.exercises.map((e) => ({ ...e, plan: null })) }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/12/edit');
    expect(screen.getByText('Nate manages this routine.', { exact: false })).toHaveTextContent('Open a step to set your targets.');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'More sets' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveRoutineTargets).toHaveBeenCalled());
    expect(saveRoutineTargets.mock.calls[0][2][0]).toMatchObject({ stepId: 51, targetReps: null, targetSetCount: 1 });
  });

  it('clears your targets in a self-paced routine back to the plan’s, saving none of them as yours', () => {
    withEarlyAccess();
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, { ...familyNight, routineType: 'standard' }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    const reps = () => screen.getByLabelText('Target reps: Barbell Bench Press (1 of 2)');
    fireEvent.change(reps(), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear targets' }));
    expect(reps()).toHaveValue('10');
    expect(screen.queryByRole('button', { name: 'Clear targets' })).not.toBeInTheDocument();
    expect(__routineStore.draft().rows[0]).toMatchObject({ targetWeight: null, targetReps: null });
  });

  // 2.7's end user test, PRG-F9: a trainer setting a client's numbers read "only for you".
  it('says whose numbers they are when it is somebody else', () => {
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb', earlyAccess: ['family_routines'] },
      people: [{ id: 7, name: 'Una' }, { id: 8, name: 'Riley', isPrimary: true }],
      membership: { accountRole: 'MANAGER', personId: 8 },
    });
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    expect(screen.getByText('The sets and reps are the plan’s. What you change here is only for Una.')).toBeInTheDocument();
  });

  it('shows the plan’s reps as the target, and saves only what the person typed', async () => {
    withEarlyAccess();
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    const group = screen.getByRole('group', { name: 'Your targets: Barbell Bench Press (1 of 2)' });
    expect(within(group).getByText('The sets and reps are the plan’s. What you change here is only for you.')).toBeInTheDocument();
    expect(within(group).getByLabelText('Target reps: Barbell Bench Press (1 of 2)')).toHaveValue('10');
    fireEvent.change(within(group).getByLabelText('Target weight: Barbell Bench Press (1 of 2)'), { target: { value: '42.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveRoutineTargets).toHaveBeenCalled());
    expect(updateRoutine).not.toHaveBeenCalled();
    expect(saveRoutineTargets).toHaveBeenCalledWith(7, 12, [
      { stepId: 51, targetWeight: 42.5, targetReps: null, targetUnit: 'lb', targetSets: [], targetSetCount: 0 },
      { stepId: 52, targetWeight: 20, targetReps: 12, targetUnit: 'lb' },
    ]);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Targets saved'));
  });

  it('clears back to the plan, which stays the plan’s', () => {
    withEarlyAccess();
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    expect(screen.queryByRole('button', { name: 'Clear targets' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Target reps: Barbell Bench Press (1 of 2)'), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear targets' }));
    expect(screen.getByLabelText('Target reps: Barbell Bench Press (1 of 2)')).toHaveValue('10');
    expect(screen.queryByRole('button', { name: 'Clear targets' })).not.toBeInTheDocument();
    expect(__routineStore.draft().rows[0]).toMatchObject({ targetWeight: null, targetReps: null });
  });

  it('plans a different weight and reps each round behind one switch, and saves them', async () => {
    withEarlyAccess();
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, { ...familyNight, rounds: 3 }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Dumbbell Curl (2 of 2)' }));
    const group = screen.getByRole('group', { name: 'Your targets: Dumbbell Curl (2 of 2)' });
    const box = (what, round) => within(group).getByLabelText(`Target ${what}, round ${round}: Dumbbell Curl (2 of 2)`);
    expect(within(group).getByText('Every round')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('switch', { name: 'Different weight and reps each round' }));
    expect(within(group).queryByText('Every round')).not.toBeInTheDocument();
    expect(box('weight', 3)).toHaveValue('20');
    fireEvent.change(box('weight', 2), { target: { value: '25' } });
    fireEvent.change(box('reps', 2), { target: { value: '10' } });
    fireEvent.change(box('weight', 3), { target: { value: '30' } });
    fireEvent.change(box('reps', 3), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText(/20×12, 25×10, 30×8 lb/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveRoutineTargets).toHaveBeenCalled());
    const set = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: 'lb' });
    expect(saveRoutineTargets.mock.calls[0][2][1]).toEqual({ stepId: 52, ...set(20, 12), targetSets: [set(20, 12), set(25, 10), set(30, 8)] });
  });

  it('offers no switch where nothing repeats, or for a hold', () => {
    withEarlyAccess();
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Dumbbell Curl (2 of 2)' }));
    expect(screen.getByRole('group', { name: 'Your targets: Dumbbell Curl (2 of 2)' })).toHaveTextContent('Target');
    expect(screen.queryByRole('switch', { name: /each round/ })).not.toBeInTheDocument();
  });

  it('half-typed numbers are never saved', () => {
    withEarlyAccess();
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Dumbbell Curl (2 of 2)' }));
    const reps = screen.getByLabelText('Target reps: Dumbbell Curl (2 of 2)');
    fireEvent.change(reps, { target: { value: '0' } });
    expect(reps).toHaveValue('0');
    expect(__routineStore.draft().rows[1].targetReps).toBe(12);
    fireEvent.change(reps, { target: { value: '' } });
    expect(__routineStore.draft().rows[1].targetReps).toBeNull();
  });

  it('names whose targets they are when logging for somebody else', () => {
    withEarlyAccess();
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb', earlyAccess: ['family_routines'] },
      people: household,
      membership: { accountRole: 'OWNER', personId: 5 },
    });
    renderAt('/app/routines/12/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    expect(screen.getByRole('group', { name: "Sam's targets: Barbell Bench Press (1 of 2)" })).toBeInTheDocument();
  });
});

// Phase 3: the Timed switch, each step's settings, Duplicate, "No time set", the rest row and
// the total. Only for a household with early access to timed routines.
describe('RoutineBuilder: timed routines', () => {
  const timedCatalog = [
    ...catalog,
    { id: 5, name: 'Run', trackingType: 'duration', loadType: 'bodyweight', primaryMuscles: ['quads'], secondaryMuscles: [] },
    { id: 6, name: 'Plank', trackingType: 'duration', loadType: 'bodyweight', primaryMuscles: ['abs'], secondaryMuscles: [] },
  ];
  const intervals = {
    id: 20,
    name: 'Intervals',
    routineType: 'timed',
    exercises: [
      { id: 61, exerciseId: 5, exerciseName: 'Run', stepMode: 'countdown', durationSeconds: 360, restAfterSeconds: 60, note: 'Easy pace' },
      { id: 62, exerciseId: 1, exerciseName: 'Barbell Bench Press', stepMode: 'until_done', restAfterSeconds: 90, targetWeight: 135, targetReps: 10, targetUnit: 'lb' },
      { id: 63, exerciseId: 6, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: null, restAfterSeconds: 30 },
    ],
  };

  function withTimedAccess() {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb', earlyAccess: ['timed_routines'] } });
  }

  beforeEach(() => {
    useExercises.mockReturnValue({ exercises: timedCatalog, loading: false, unavailable: false, refetch: vi.fn() });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [push, intervals], loading: false, refetch: vi.fn() }));
  });

  const openStep = (position) => fireEvent.click(screen.getByRole('button', { name: `Details: ${position}` }));
  const savedRequest = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    return updateRoutine.mock.calls[0][2];
  };

  it('offers no Timed switch without early access', () => {
    renderAt('/app/routines/9/edit');
    expect(screen.queryByRole('switch', { name: 'Timed' })).not.toBeInTheDocument();
  });

  it('turning Timed on gives every step its default, and saves a timed routine', async () => {
    withTimedAccess();
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [{ ...push, exercises: [...push.exercises, { exerciseId: 5 }, { exerciseId: 6 }] }],
      loading: false,
      refetch: vi.fn(),
    }));
    renderAt('/app/routines/9/edit');
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    // Cardio 5:00, any other Time exercise 0:30, a rep exercise Until done; no rest.
    expect(screen.getByText('About 6 min')).toBeInTheDocument();
    expect(screen.getByText('plus 2 untimed steps')).toBeInTheDocument();
    const request = await savedRequest();
    expect(request.routineType).toBe('timed');
    expect(request.exercises.map(({ stepMode, durationSeconds, restAfterSeconds }) => [stepMode, durationSeconds, restAfterSeconds])).toEqual([
      ['until_done', null, null],
      ['until_done', null, null],
      ['countdown', 300, null],
      ['countdown', 30, null],
    ]);
    // The targets ride along as before.
    expect(request.exercises[0]).toMatchObject({ targetWeight: 185, targetReps: 5, targetUnit: 'kg' });
  });

  it('opens a timed routine with its summaries, its rest rows and its total', () => {
    withTimedAccess();
    renderAt('/app/routines/20/edit');
    expect(screen.getByRole('switch', { name: 'Timed' })).toBeChecked();
    expect(screen.getByText('About 9 min')).toBeInTheDocument();
    expect(screen.getByText('plus 2 untimed steps')).toBeInTheDocument();
    expect(screen.getByText(facts('6:00 · Easy pace'))).toBeInTheDocument();
    expect(screen.getByText(facts('Until done · 135 lb × 10'))).toBeInTheDocument();
    expect(screen.getByText('No time set')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rest 1:00 after Run (1 of 3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rest 1:30 after Barbell Bench Press (2 of 3)' })).toBeInTheDocument();
    // The last step's rest is kept but never run, so never drawn.
    expect(screen.queryByRole('button', { name: /^Rest 0:30 after/ })).not.toBeInTheDocument();
  });

  it('changes a step kind, its time, its rest and its note, and saves them', async () => {
    withTimedAccess();
    renderAt('/app/routines/20/edit');
    openStep('Plank (3 of 3)');
    const group = screen.getByRole('group', { name: 'Step settings: Plank (3 of 3)' });
    // The last step offers no rest after.
    expect(within(group).queryByRole('button', { name: /^Rest after/ })).not.toBeInTheDocument();
    // Custom opens the time picker, titled Time and with no Clear (decision 12).
    fireEvent.click(within(group).getByRole('button', { name: 'Custom time' }));
    const sheet = screen.getByRole('dialog', { name: 'Time' });
    expect(within(sheet).queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    fireEvent.keyDown(within(sheet).getByRole('listbox', { name: 'Seconds' }), { key: '4' });
    fireEvent.keyDown(within(sheet).getByRole('listbox', { name: 'Seconds' }), { key: '5' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(within(group).getByRole('button', { name: 'Custom time 0:45' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('No time set')).not.toBeInTheDocument();

    openStep('Barbell Bench Press (2 of 3)');
    const bench = screen.getByRole('group', { name: 'Step settings: Barbell Bench Press (2 of 3)' });
    fireEvent.click(within(bench).getByRole('button', { name: 'Countdown' }));
    // A Countdown with no time yet: the amber cue.
    expect(within(bench).getByText('Pick a time for this countdown.')).toBeInTheDocument();
    fireEvent.click(within(bench).getByRole('button', { name: '1:00' }));
    expect(within(bench).getByRole('button', { name: '1:00' })).toHaveAttribute('aria-pressed', 'true');
    // One quiet row until there is a note.
    fireEvent.click(screen.getByRole('button', { name: 'Add a step note: Barbell Bench Press (2 of 3)' }));
    fireEvent.change(screen.getByLabelText('Step note: Barbell Bench Press (2 of 3)'), { target: { value: '  Pause at the bottom ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    const request = await savedRequest();
    expect(request.exercises[2]).toMatchObject({ stepMode: 'countdown', durationSeconds: 45, restAfterSeconds: 30 });
    expect(request.exercises[1]).toMatchObject({ stepMode: 'countdown', durationSeconds: 60, note: 'Pause at the bottom' });
  });

  it('Duplicate puts an exact copy of the step right below it, as a new step', async () => {
    withTimedAccess();
    renderAt('/app/routines/20/edit');
    openStep('Run (1 of 3)');
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate: Run (1 of 3)' }));
    expect(stepNames()).toEqual(['Run', 'Run', 'Barbell Bench Press', 'Plank']);
    const request = await savedRequest();
    const { id, ...original } = request.exercises[0];
    expect(id).toBe(61);
    expect(request.exercises[1]).toEqual(original);
    expect(original).toMatchObject({ exerciseId: 5, stepMode: 'countdown', durationSeconds: 360, restAfterSeconds: 60, note: 'Easy pace' });
  });

  it('Duplicate is there on a self-paced routine too, the targets copied', async () => {
    renderAt('/app/routines/9/edit');
    openStep('Barbell Bench Press (1 of 2)');
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate: Barbell Bench Press (1 of 2)' }));
    expect(stepNames()).toEqual(['Barbell Bench Press', 'Barbell Bench Press', 'Dumbbell Curl']);
    const request = await savedRequest();
    expect(request.exercises[1]).toMatchObject({ exerciseId: 1, targetWeight: 185, targetReps: 5 });
    expect(request.exercises[1]).not.toHaveProperty('id');
  });

  it('turning Timed off hides the settings and keeps them', async () => {
    withTimedAccess();
    renderAt('/app/routines/20/edit');
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    expect(screen.queryByText(/untimed steps/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Rest 1:00 after/ })).not.toBeInTheDocument();
    openStep('Run (1 of 3)');
    expect(screen.queryByRole('group', { name: /^Step settings/ })).not.toBeInTheDocument();
    const request = await savedRequest();
    expect(request.routineType).toBe('standard');
    expect(request.exercises[0]).toMatchObject({ stepMode: 'countdown', durationSeconds: 360, restAfterSeconds: 60, note: 'Easy pace' });
  });

  // A household that has lost early access still sees a timed routine as one, and may turn it off;
  // the server refuses only turning it ON.
  it('keeps a timed routine timed without early access, with the switch to turn it off', () => {
    renderAt('/app/routines/20/edit');
    expect(screen.getByText('About 9 min')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Timed' })).toBeChecked();
  });
});

// Rounds and sections (the builder hand-off, Dec 2026): a warm-up and a cool-down that play once,
// a Workout that repeats, and a rest between rounds.
describe('RoutineBuilder: rounds and sections', () => {
  const circuit = {
    id: 30,
    name: 'Circuit',
    routineType: 'timed',
    rounds: 3,
    roundRestSeconds: 60,
    roundRestUntilReady: false,
    exercises: [
      { id: 71, exerciseId: 3, exerciseName: 'Dumbbell Curl', section: 'warmup', stepMode: 'until_done' },
      { id: 72, exerciseId: 1, exerciseName: 'Barbell Bench Press', section: 'main', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 20 },
      { id: 73, exerciseId: 2, exerciseName: 'Barbell Back Squat', section: 'main', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 15 },
      { id: 74, exerciseId: 4, exerciseName: 'Cable Row', section: 'cooldown', stepMode: 'until_done' },
    ],
  };
  const savedRequest = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    return updateRoutine.mock.calls[0][2];
  };

  beforeEach(() => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb', earlyAccess: ['timed_routines'] } });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [circuit], loading: false, refetch: vi.fn() }));
  });

  it('draws each section in its own box, the Workout repeating, with the round rest and the total', () => {
    renderAt('/app/routines/30/edit');
    const workout = screen.getByRole('group', { name: 'Superset' });
    expect(within(workout).getByText('3 rounds')).toBeInTheDocument();
    expect(within(workout).getByRole('button', { name: /^Timing, Superset: 0:30\seach · rest\s0:20 · 1:00\sbetween\srounds$/ })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Cool-down' })).toBeInTheDocument();
    // The last step of a section has no rest line; nothing rests between sections.
    expect(screen.getByRole('button', { name: 'Rest 0:20 after Barbell Bench Press (2 of 4)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /after Barbell Back Squat/ })).not.toBeInTheDocument();
    // 3 x (30 + 20 + 30) + 2 x 60 = 360s; the warm-up and cool-down are untimed, counted once.
    expect(screen.getByText('About 6 min')).toBeInTheDocument();
    expect(screen.getByText('plus 2 untimed steps')).toBeInTheDocument();
  });

  // The time sheet of the Workout's box.
  const openTiming = () => fireEvent.click(screen.getByRole('button', { name: /^Timing/ }));

  it('changes the rounds down to two, and Ungroup plays its exercises once', async () => {
    renderAt('/app/routines/30/edit');
    fireEvent.click(screen.getByRole('button', { name: 'More rounds' }));
    expect(screen.getByText('4 rounds')).toBeInTheDocument();
    for (let i = 0; i < 2; i++) fireEvent.click(screen.getByRole('button', { name: 'Fewer rounds' }));
    expect(screen.getByRole('button', { name: 'Fewer rounds' })).toBeDisabled();
    openTiming();
    fireEvent.click(screen.getByRole('button', { name: 'Ungroup' }));
    expect(screen.queryByRole('group', { name: 'Superset' })).not.toBeInTheDocument();
    expect(await savedRequest()).toMatchObject({ rounds: 1, exercises: [{}, { restAfterSeconds: 20 }, {}, {}] });
  });

  it('rests between rounds until ready', async () => {
    renderAt('/app/routines/30/edit');
    openTiming();
    fireEvent.click(screen.getByRole('button', { name: 'Rest between rounds 1:00' }));
    const sheet = screen.getByRole('dialog', { name: 'Rest between rounds' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Until ready' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Rest between rounds Until ready' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('plus 2 untimed steps and rests until ready')).toBeInTheDocument();
    expect((await savedRequest()).roundRestUntilReady).toBe(true);
  });

  it('moves a step into the warm-up with its grip, and saves every step’s section', async () => {
    renderAt('/app/routines/30/edit');
    // Out of its circuit first, then into the warm-up.
    for (let i = 0; i < 2; i++) fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Barbell Bench Press (2 of 4)' }), { key: 'ArrowUp' });
    expect(within(screen.getByRole('group', { name: 'Warm-up' })).getByRole('button', { name: /^Reorder: Barbell Bench Press/ })).toBeInTheDocument();
    const request = await savedRequest();
    expect(request.exercises.map((e) => [e.exerciseId, e.section])).toEqual([
      [3, 'warmup'],
      [1, 'warmup'],
      [2, 'main'],
      [4, 'cooldown'],
    ]);
  });

  // Nate, Dec 28: a checkbox above a wheel at 0:00 was not the switch an exercise's own sheet has.
  it('switches the rest between rounds to a Countdown and back, and the X keeps neither (Duet, Dec 11)', () => {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [{ ...circuit, roundRestSeconds: null, roundRestUntilReady: true }],
      loading: false,
      refetch: vi.fn(),
    }));
    renderAt('/app/routines/30/edit');
    openTiming();
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rest between rounds Until ready' }));
      return within(screen.getByRole('dialog', { name: 'Rest between rounds' }));
    };
    let sheet = open();
    expect(sheet.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Until ready' })).toHaveAttribute('aria-pressed', 'true');
    expect(sheet.getByText('Waits for a tap before the next round.')).toBeInTheDocument();
    expect(sheet.queryByRole('listbox')).not.toBeInTheDocument();
    expect(sheet.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    fireEvent.click(sheet.getByRole('button', { name: 'Countdown' }));
    expect(sheet.getByRole('option', { name: '1', selected: true })).toBeInTheDocument();
    // Nothing is decided until Done: closing keeps Until ready.
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }));
    sheet = open();
    fireEvent.click(sheet.getByRole('button', { name: 'Countdown' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Rest between rounds 1:00' })).toBeInTheDocument();
  });

  it('keeps the focus on a grip whose arrow moved it into another section (Duet, Dec 11)', () => {
    renderAt('/app/routines/30/edit');
    const grip = () => screen.getByRole('button', { name: 'Reorder: Barbell Bench Press (2 of 4)' });
    grip().focus();
    fireEvent.keyDown(grip(), { key: 'ArrowUp' });
    expect(grip()).toHaveFocus();
    fireEvent.keyDown(grip(), { key: 'ArrowUp' });
    const moved = within(screen.getByRole('group', { name: 'Warm-up' })).getByRole('button', { name: /^Reorder: Barbell Bench Press/ });
    expect(moved).toHaveFocus();
  });

  // Duet, Dec 13: once its only step left, the Warm-up had no heading, and no arrow press reached it.
  it('moves a step back into a section its arrow emptied', () => {
    renderAt('/app/routines/30/edit');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Dumbbell Curl (1 of 4)' }), { key: 'ArrowDown' });
    expect(screen.queryByRole('group', { name: 'Warm-up' })).not.toBeInTheDocument();
    const grip = within(screen.getByRole('group', { name: 'Workout' })).getByRole('button', { name: 'Reorder: Dumbbell Curl (1 of 4)' });
    grip.focus();
    fireEvent.keyDown(grip, { key: 'ArrowUp' });
    const back = within(screen.getByRole('group', { name: 'Warm-up' })).getByRole('button', { name: 'Reorder: Dumbbell Curl (1 of 4)' });
    expect(back).toHaveFocus();
    expect(screen.getByText('Dumbbell Curl moved to step 1 of 4 in warm-up.')).toBeInTheDocument();
  });

  // Its warm-up and cool-down show since Nate, 2026-12-28; its rounds still don't.
  it('shows no rounds on a standard routine, keeping what it had (Nate, Dec 13)', async () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...circuit, routineType: 'standard' }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/30/edit');
    expect(screen.queryByRole('group', { name: /^Rounds/ })).not.toBeInTheDocument();
    expect(['Warm-up', 'Workout', 'Cool-down'].map((name) => screen.getByRole('group', { name }).querySelectorAll('li').length)).toEqual([1, 2, 1]);
    // Turning Timed on brings the rounds back, as they were.
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    expect(screen.getByRole('group', { name: 'Rounds, Superset' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Warm-up' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    const request = await savedRequest();
    expect(request).toMatchObject({ routineType: 'standard', rounds: 3 });
    expect(request.exercises.map((e) => e.section)).toEqual(['warmup', 'main', 'main', 'cooldown']);
  });

  it('counts an untimed step every time it plays (Nate, Dec 13)', () => {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [{ ...circuit, exercises: circuit.exercises.map((e) => (e.id === 73 ? { ...e, stepMode: 'until_done' } : e)) }],
      loading: false,
      refetch: vi.fn(),
    }));
    renderAt('/app/routines/30/edit');
    // The squat Until done over 3 rounds, plus the warm-up and cool-down once each.
    expect(screen.getByText('plus 5 untimed steps')).toBeInTheDocument();
  });

  it('copies a step’s rest to every step in its section', async () => {
    renderAt('/app/routines/30/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (2 of 4)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use for all steps' }));
    // It says what it did, in the sheet (Duet, Dec 11; a toast would play out under the sheet): two
    // workout steps, the last of which rests on nothing.
    expect(screen.getByText('Rest 0:20 set on 1 step.')).toHaveAttribute('role', 'status');
    expect(showToast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const request = await savedRequest();
    expect(request.exercises.map((e) => e.restAfterSeconds)).toEqual([null, 20, 20, null]);
  });
});

// Several circuits in one routine, and the settings a plain one keeps out of the way until they are used
// (Nate, Dec 27: "the calmer builder").
describe('RoutineBuilder: circuits', () => {
  const step = (id, exerciseId, exerciseName, extra) => ({ id, exerciseId, exerciseName, section: 'main', stepMode: 'countdown', durationSeconds: 40, ...extra });
  const plain = {
    id: 40,
    name: 'Quick',
    routineType: 'timed',
    rounds: 3,
    roundRestSeconds: 60,
    circuits: [],
    exercises: [step(1, 1, 'Barbell Bench Press', { restAfterSeconds: 20 }), step(2, 2, 'Barbell Back Squat'), step(3, 3, 'Dumbbell Curl')],
  };
  const two = {
    ...plain,
    rounds: 1,
    roundRestSeconds: null,
    circuits: [
      { id: 5, name: 'Strength', rounds: 3, oneAtATime: false, roundRestSeconds: 60, roundRestUntilReady: false, restAfterSeconds: 90, restAfterUntilReady: false },
      { id: 6, name: null, rounds: 2, oneAtATime: false, roundRestSeconds: null, roundRestUntilReady: false, restAfterSeconds: null, restAfterUntilReady: false },
    ],
    exercises: [
      step(1, 1, 'Barbell Bench Press', { circuitId: 5, restAfterSeconds: 20 }),
      step(2, 2, 'Barbell Back Squat', { circuitId: 5 }),
      step(3, 3, 'Dumbbell Curl', { circuitId: 6 }),
      step(4, 4, 'Cable Row', { circuitId: 6 }),
    ],
  };
  const gym = {
    id: 40,
    name: 'Gym',
    routineType: 'standard',
    circuits: [],
    exercises: [
      { id: 1, exerciseId: 1, exerciseName: 'Barbell Bench Press' },
      { id: 2, exerciseId: 2, exerciseName: 'Barbell Back Squat' },
      { id: 3, exerciseId: 3, exerciseName: 'Dumbbell Curl' },
    ],
  };
  const open = (routine) => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/40/edit');
  };
  const press = (name, within_ = screen) => fireEvent.click(within_.getByRole('button', { name }));
  const saved = async () => {
    press('Save');
    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    return updateRoutine.mock.calls[0][2];
  };
  const box = (name) => within(screen.getByRole('group', { name }));

  beforeEach(() => {
    useAuth.mockReturnValue({ account: { defaultUnit: 'lb', earlyAccess: ['timed_routines'] } });
  });

  const list = { ...plain, rounds: 1, roundRestSeconds: null };

  it('starts as a plain list, with everything else under More options', () => {
    open(list);
    expect(screen.queryByRole('button', { name: 'Superset/circuit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Rounds/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /No rest/ })).not.toBeInTheDocument();
    press('More options');
    const sheet = within(screen.getByRole('dialog', { name: 'More options' }));
    // In the order they come on the page (Nate, 2026-12-28).
    const names = sheet.getAllByRole('button').map((b) => b.querySelector('strong')?.textContent).filter(Boolean);
    expect(names).toEqual(['Warm-up', 'Superset/circuit', 'Cool-down', 'Tags']);
  });

  // Nate, 2026-12-28: both kinds of routine, "to align exactly to the timed routines".
  it.each([
    ['timed', () => list],
    ['self-paced', () => gym],
  ])('adds a warm-up and a cool-down to a %s routine, once the workout has exercises', async (_, routine) => {
    open(routine());
    press('More options');
    press(/^Warm-up/, within(screen.getByRole('dialog', { name: 'More options' })));
    expect(within(screen.getByRole('group', { name: 'Add to section' })).getByRole('button', { name: 'Warm-up' })).toHaveAttribute('aria-pressed', 'true');
    press('Cable Row');
    press('Add 1 to the warm-up');
    // Or from Add exercises, which opens on the Workout.
    press('Add exercises');
    const sections = within(screen.getByRole('group', { name: 'Add to section' }));
    expect(sections.getByRole('button', { name: 'Workout' })).toHaveAttribute('aria-pressed', 'true');
    press('Cool-down', sections);
    press('Cable Row');
    press('Add 1 to the cool-down');
    press('More options');
    expect(screen.queryByRole('button', { name: /^(Warm-up|Cool-down) ?Once/ })).not.toBeInTheDocument();
    press('Close');
    expect(['Warm-up', 'Workout', 'Cool-down'].map((name) => screen.getByRole('group', { name }).querySelectorAll('li').length)).toEqual([1, 3, 1]);
    // Its own button adds to it, and the workout's to the workout.
    press('Add exercises to Warm-up');
    expect(screen.getByRole('button', { name: 'Warm-up' })).toHaveAttribute('aria-pressed', 'true');
    press('Cancel');
    expect((await saved()).exercises.map((e) => [e.exerciseId, e.section])).toEqual([
      [4, 'warmup'], [1, 'main'], [2, 'main'], [3, 'main'], [4, 'cooldown'],
    ]);
  });

  it('adds each exercise to the section it was ticked in', async () => {
    open(list);
    press('Add exercises');
    press('Cable Row');
    press('Cool-down', within(screen.getByRole('group', { name: 'Add to section' })));
    press('Dumbbell Curl');
    // Only how many on the button: a list of places ran off both its ends (2.7's end user test, RTN-F6).
    expect(screen.getByRole('button', { name: 'Add 2 exercises: 1 to workout, 1 to cool-down' })).toHaveTextContent(/^Add 2 exercises$/);
    press('Add 2 exercises: 1 to workout, 1 to cool-down');
    expect(box('Cool-down').getAllByRole('listitem')).toHaveLength(1);
    expect((await saved()).exercises.slice(-2).map((e) => [e.exerciseId, e.section])).toEqual([[4, 'main'], [3, 'cooldown']]);
  });

  it('keeps the ways into a self-paced workout before its cool-down', () => {
    const [first, second, third] = gym.exercises;
    const loop = { ...gym, circuits: [{ id: 5, name: null, rounds: 3 }] };
    open({ ...loop, exercises: [{ ...first, circuitId: 5 }, { ...second, circuitId: 5 }, { ...third, section: 'cooldown' }] });
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    const at = (name) => names.indexOf(name);
    expect(at('Add exercises')).toBeGreaterThan(at('Add exercises to Superset'));
    expect(at('Details: Dumbbell Curl (3 of 3)')).toBeGreaterThan(at('Add exercises'));
  });

  it('keeps a way into a self-paced workout with only a warm-up', () => {
    open({ ...gym, exercises: [{ ...gym.exercises[0], section: 'warmup' }] });
    expect(box('Workout').getByRole('button', { name: 'Add exercises' })).toBeInTheDocument();
  });

  // Nate, 2026-12-28: under the cool-down it read as the cool-down's.
  it('has More options at the foot with the total, under the line, or alone there with no total', () => {
    open(plain);
    const foot = document.querySelector('.routine-builder-bar');
    expect(within(foot).getByText(/^About /)).toBeInTheDocument();
    expect(within(foot).getByRole('button', { name: 'More options' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    expect(within(document.querySelector('.routine-builder-bar--end')).getByRole('button', { name: 'More options' })).toBeInTheDocument();
  });

  // Nate, 2026-12-28: "it places the circuit on the screen with the add exercise button, just like you are familiar with".
  it.each([
    ['timed', () => list],
    ['self-paced', () => gym],
  ])('puts an empty circuit on the page of a %s routine, with its own Add exercises', async (_, routine) => {
    const name = 'Superset/circuit';
    open(routine());
    press('More options');
    press(/^Superset\/circuit/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Repeat as/ })).not.toBeInTheDocument();
    expect(box(name).getByText('3 rounds')).toBeInTheDocument();
    expect(box(name).getByRole('button', { name: `Add exercises to ${name}` })).toHaveFocus();
    // Another tap on it is the same one, and its rounds and name can be set first.
    press('More options');
    press(/^Superset\/circuit/);
    expect(screen.getAllByRole('group', { name })).toHaveLength(1);
    press('More rounds', box(name));
    press(`Add exercises to ${name}`);
    press('Cable Row');
    press(/^Add 1 to /);
    expect(document.querySelector('[data-empty-circuit]')).toBeNull();
    const request = await saved();
    expect(request.circuits[request.circuits.length - 1]).toMatchObject({ rounds: 4 });
    expect(request.exercises.map((e) => e.circuit)).toEqual([0, 0, 0, 1]);
  });

  it('saves nothing of an empty circuit, and Remove in its sheet takes it away', async () => {
    open(list);
    press('More options');
    press(/^Superset\/circuit/);
    press(/^Edit Superset\/circuit/);
    const sheet = within(screen.getByRole('dialog', { name: 'Superset/circuit' }));
    for (const name of ['Ungroup', 'Duplicate', 'Move up']) expect(sheet.queryByRole('button', { name })).not.toBeInTheDocument();
    press('Remove', sheet);
    expect(screen.queryByRole('group', { name: 'Superset/circuit' })).not.toBeInTheDocument();
    press('More options');
    press(/^Superset\/circuit/);
    expect(await saved()).toMatchObject({ rounds: 1, circuits: [] });
  });

  it('puts an exercise in the empty circuit from its own sheet', async () => {
    open(list);
    press('More options');
    press(/^Superset\/circuit/);
    press('Details: Dumbbell Curl (3 of 3)');
    press(/^Add to a superset or circuit/);
    press(/^Superset\/circuit ?Empty/);
    expect(box('Superset/circuit').getByRole('button', { name: /^Details: Dumbbell Curl/ })).toBeInTheDocument();
    expect(document.querySelector('[data-empty-circuit]')).toBeNull();
  });

  it('starts a new routine with a circuit', () => {
    open({ ...list, exercises: [] });
    press('More options');
    press(/^Superset\/circuit/);
    expect(screen.getByText('Workout')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Add exercises/ })).toHaveLength(1);
    press('Save');
    expect(screen.getByText('Add at least one exercise.')).toBeInTheDocument();
  });

  it('adds a circuit after the first, with rounds and rest like it, and saves both', async () => {
    open(plain);
    press('More options');
    press(/^Superset\/circuit/);
    press('Add exercises to Superset/circuit');
    expect(screen.getByText('Tick two exercises for a superset, or more for a circuit.')).toBeInTheDocument();
    press('Cable Row');
    press(/^Add 1 to /);
    expect(box('Circuit').getByText('3 rounds')).toBeInTheDocument();
    // Still a box, to be added to.
    expect(box('Superset/circuit').getByText('3 sets')).toBeInTheDocument();
    expect(await saved()).toMatchObject({
      circuits: [
        { rounds: 3, roundRestSeconds: 60 },
        { rounds: 3, roundRestSeconds: 60 },
      ],
      exercises: [{ circuit: 0 }, { circuit: 0 }, { circuit: 0 }, { circuit: 1, exerciseId: 4 }],
    });
  });

  it('adds an exercise on its own after the last circuit, as a plain row', async () => {
    open(two);
    press('Add exercises');
    expect(within(screen.getByRole('group', { name: 'Add to superset or circuit' })).getByRole('button', { name: 'On their own' })).toHaveAttribute('aria-pressed', 'true');
    press('Cable Row');
    press('Add 1 to the routine');
    expect(screen.queryByRole('group', { name: 'Cable Row' })).not.toBeInTheDocument();
    expect(screen.queryByText('Plays once')).not.toBeInTheDocument();
    // More of them go in the same list, so there is one way in after the circuits.
    expect(screen.getAllByRole('button', { name: 'Add exercises' })).toHaveLength(1);
    const { circuits, exercises } = await saved();
    expect(circuits.map((c) => c.rounds)).toEqual([3, 2, 1]);
    expect(exercises[exercises.length - 1]).toMatchObject({ circuit: 2, exerciseId: 4 });
  });

  it('does an exercise on its own for several sets, from its sheet', async () => {
    open(list);
    press('Details: Barbell Back Squat (2 of 3)');
    press('More sets');
    press('More sets');
    expect(screen.getByRole('button', { name: /^Rest between sets/ })).toBeInTheDocument();
    press('Done');
    expect(screen.getByText(facts('3 sets · 0:40'))).toBeInTheDocument();
    expect((await saved()).circuits.map((c) => c.rounds)).toEqual([1, 3, 1]);
  });

  it('takes an exercise out of its circuit from its sheet, and puts it in another', async () => {
    open({ ...two, exercises: [...two.exercises, step(5, 3, 'Dumbbell Curl', { circuitId: 5 })] });
    press('Details: Barbell Bench Press (1 of 5)');
    press('Superset/circuit: Barbell Bench Press (1 of 5) Strength');
    const where = () => within(screen.getByRole('dialog', { name: 'Where Barbell Bench Press goes' }));
    expect(where().getByRole('button', { name: /^Strength/ })).toHaveAttribute('aria-pressed', 'true');
    press(/^On its own/, where());
    press(/^Add to a superset or circuit/);
    press(/^Superset 2/, where());
    press('Done');
    expect(box('Circuit').getByRole('button', { name: /^Details: Barbell Bench Press/ })).toBeInTheDocument();
    expect((await saved()).exercises.map((e) => [e.exerciseId, e.circuit])).toEqual([[2, 0], [3, 0], [3, 1], [4, 1], [1, 1]]);
  });

  it('keeps a way into a Workout with nothing in it yet', async () => {
    open({ ...plain, exercises: plain.exercises.slice(0, 1).map((e) => ({ ...e, section: 'warmup' })) });
    press('Add exercises');
    press('Cable Row');
    press('Add 1 to the routine');
    expect((await saved()).exercises).toMatchObject([{ section: 'warmup' }, { section: 'main', exerciseId: 4 }]);
  });

  it('changes a circuit’s name and rounds on its own', async () => {
    open(two);
    press('More rounds', box('Superset 2'));
    press('Edit Strength, 3 rounds');
    const sheet = within(screen.getByRole('dialog', { name: 'Strength' }));
    press('Rename Strength', sheet);
    fireEvent.change(sheet.getByRole('textbox', { name: 'Name' }), { target: { value: 'Heavy' } });
    press('Done', sheet);
    expect((await saved()).circuits).toMatchObject([
      { id: 5, name: 'Heavy', rounds: 3 },
      { id: 6, name: null, rounds: 3, oneAtATime: false },
    ]);
  });

  it('duplicates a circuit in a self-paced routine too, right below it', async () => {
    open({ ...two, routineType: 'standard' });
    press('Edit Strength, 3 rounds');
    press('Duplicate', within(screen.getByRole('dialog', { name: 'Strength' })));
    const request = await saved();
    expect(request.circuits.map((c) => [c.name, c.rounds])).toEqual([['Strength', 3], [null, 3], [null, 2]]);
    expect(request.exercises.map((e) => [e.exerciseId, e.circuit])).toEqual([[1, 0], [2, 0], [1, 1], [2, 1], [3, 2], [4, 2]]);
  });

  it('renames a circuit in the sheet’s title, and goes back to its own name when emptied', () => {
    open(two);
    press('Edit Strength, 3 rounds');
    press('Rename Strength');
    const field = () => screen.getByRole('textbox', { name: 'Name' });
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: 'Heavy ' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: 'Heavy' })).toHaveFocus();

    press('Rename Heavy');
    fireEvent.change(field(), { target: { value: '' } });
    expect(field()).toHaveAttribute('placeholder', 'Superset 1');
    fireEvent.blur(field());
    expect(screen.getByRole('dialog', { name: 'Superset 1' })).toBeInTheDocument();
  });

  it('says whose times change before one time goes to every exercise', async () => {
    open({ ...two, exercises: two.exercises.map((e) => (e.id === 2 ? { ...e, durationSeconds: 50 } : e)) });
    press('Edit Strength, 3 rounds');
    expect(screen.getByRole('button', { name: /^Rest after each exercise/ })).toBeInTheDocument();
    press(/^Time per exercise/);
    const sheet = within(screen.getByRole('dialog', { name: 'Time per exercise' }));
    expect(sheet.getByText(/^This (also changes|replaces)/)).toBeInTheDocument();
    fireEvent.keyDown(sheet.getByRole('listbox', { name: 'Seconds' }), { key: '3' });
    fireEvent.keyDown(sheet.getByRole('listbox', { name: 'Seconds' }), { key: '0' });
    press('Use for both', sheet);
    press('Done');
    const { exercises } = await saved();
    expect(exercises.map((e) => e.durationSeconds)).toEqual([30, 30, 40, 40]);
  });

  // Nate, Dec 28: the same switch as on an exercise's own sheet, and the time isn't lost on the way.
  it('switches a circuit’s time between Countdown and Until done without losing it', async () => {
    open(two);
    press('Edit Strength, 3 rounds');
    const time = (kind) => {
      press(new RegExp(`^Time per exercise ${kind}`));
      return within(screen.getByRole('dialog', { name: 'Time per exercise' }));
    };
    let sheet = time('0:40');
    press('Until done', sheet);
    expect(sheet.getByText('Shows the target and waits for a tap.')).toBeInTheDocument();
    expect(sheet.queryByRole('listbox')).not.toBeInTheDocument();
    press('Countdown', sheet);
    expect(within(sheet.getByRole('listbox', { name: 'Seconds' })).getByRole('option', { selected: true })).toHaveTextContent('40');
    press('Until done', sheet);
    press('Done', sheet);
    // Opened again, it still has the time from before.
    sheet = time('Until done');
    press('Countdown', sheet);
    press('Done', sheet);
    press(/^Time per exercise 0:40/);
    press('Until done', within(screen.getByRole('dialog', { name: 'Time per exercise' })));
    press('Done', within(screen.getByRole('dialog', { name: 'Time per exercise' })));
    press('Done');
    expect((await saved()).exercises.slice(0, 2)).toMatchObject([
      { stepMode: 'until_done', durationSeconds: 40 },
      { stepMode: 'until_done', durationSeconds: 40 },
    ]);
  });

  it('starts a circuit that never had a time at 0:30, not 0:00', () => {
    open({ ...two, exercises: two.exercises.map((e) => ({ ...e, stepMode: 'until_done', durationSeconds: null })) });
    press('Edit Strength, 3 rounds');
    press(/^Time per exercise Until done/);
    const sheet = within(screen.getByRole('dialog', { name: 'Time per exercise' }));
    press('Countdown', sheet);
    press('Done', sheet);
    expect(screen.getByRole('button', { name: /^Time per exercise 0:30/ })).toBeInTheDocument();
  });

  it('moves a step out of its circuit and into the next with its grip, and says which', () => {
    open(two);
    const down = () => fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Barbell Back Squat (2 of 4)' }), { key: 'ArrowDown' });
    down();
    expect(screen.getByText('Barbell Back Squat moved to step 2 of 4 in workout.')).toBeInTheDocument();
    down();
    expect(box('Circuit').getByRole('button', { name: 'Reorder: Barbell Back Squat (2 of 4)' })).toHaveFocus();
    expect(screen.getByText('Barbell Back Squat moved to step 2 of 4 in Circuit.')).toBeInTheDocument();
  });

  it('removes a circuit, and Undo brings it back whole', async () => {
    open(two);
    press('Edit Strength, 3 rounds');
    press('Remove');
    expect(stepNames()).toEqual(['Dumbbell Curl', 'Cable Row']);
    expect(showToast.mock.calls[0][0]).toBe('Removed Strength');
    act(() => showToast.mock.calls[0][1].action.onClick());
    expect(await saved()).toMatchObject({
      circuits: [{ id: 5, name: 'Strength', rounds: 3, restAfterSeconds: 90 }, { id: 6 }],
      exercises: [{ circuit: 0 }, { circuit: 0 }, { circuit: 1 }, { circuit: 1 }],
    });
  });

  // Nate, 2026-12-28: "just make it a single place that you add a superset or circuit".
  it.each([
    ['timed', () => list],
    ['self-paced', () => gym],
  ])('makes no circuit from an exercise’s sheet in a %s routine, and says nothing of one until there is one', (_, routine) => {
    open(routine());
    const offered = () => screen.queryAllByRole('button', { name: /circuit|superset/i }).map((b) => b.getAttribute('aria-label') ?? b.textContent);
    for (const details of screen.getAllByRole('button', { name: /^Details/ })) {
      fireEvent.click(details);
      expect(offered()).toEqual([]);
      press('Done');
    }
    press('More options');
    press(/^Superset\/circuit/);
    fireEvent.click(screen.getAllByRole('button', { name: /^Details/ })[1]);
    press(/^Add to a superset or circuit/);
    const places = within(screen.getByRole('dialog', { name: /^Where/ })).getAllByRole('button', { pressed: false });
    expect(places).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^New/ })).not.toBeInTheDocument();
    fireEvent.click(places[0]);
    expect(screen.getByRole('button', { name: /^(Circuit|Superset\/circuit): / })).toBeInTheDocument();
  });

  // The way in for whoever doesn't drag: an empty one from More options, then each from its own sheet.
  const superset = (...names) => {
    press('More options');
    press(/^Superset\/circuit/);
    for (const name of names) {
      press(new RegExp(`^Details: ${name}`));
      press(/^Add to a superset or circuit/);
      press(/^Superset/, within(screen.getByRole('dialog', { name: `Where ${name} goes` })));
      press('Done');
    }
  };

  it('makes a superset of two exercises in a self-paced routine, and takes it apart again', async () => {
    open(gym);
    superset('Barbell Bench Press', 'Barbell Back Squat');
    expect(box('Superset').getByText('3 rounds')).toBeInTheDocument();
    // No clock, so no times and no order to choose.
    press('Edit Superset, 3 rounds');
    const sheet = within(screen.getByRole('dialog', { name: 'Superset' }));
    expect(sheet.queryByText('How it repeats')).not.toBeInTheDocument();
    expect(sheet.queryByRole('button', { name: /^Rest/ })).not.toBeInTheDocument();
    press('Ungroup', sheet);
    expect(screen.queryByRole('group', { name: 'Superset' })).not.toBeInTheDocument();
    expect(stepNames()).toEqual(['Dumbbell Curl', 'Barbell Bench Press', 'Barbell Back Squat']);
    // One plain group: the server keeps no circuit for it (RoutineCircuitsTest).
    expect((await saved()).circuits).toMatchObject([{ name: null, rounds: 1, oneAtATime: false }]);
  });

  // Nate, 2026-12-29: "should we align the terms in self-paced and in timed routines to use both circuit and superset?"
  it.each([
    ['timed', () => list],
    ['self-paced', () => gym],
  ])('calls two exercises a superset and three a circuit in a %s routine, until it has a name', (_, routine) => {
    open(routine());
    superset('Barbell Bench Press', 'Barbell Back Squat');
    expect(box('Superset').getByRole('button', { name: 'Add exercises to Superset' })).toHaveTextContent('Add to superset');
    press('Add exercises to Superset');
    press('Cable Row');
    press('Add 1 to Superset');
    expect(box('Circuit').getByRole('button', { name: 'Add exercises to Circuit' })).toHaveTextContent('Add to circuit');
    press(/^Edit Circuit/);
    press('Rename Circuit');
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Push' } });
    press('Done');
    expect(box('Push').getByText('3 rounds')).toBeInTheDocument();
  });

  // Nate, 2026-12-28: "I want to use common patterns wherever possible".
  it('says the same things of a superset as of a circuit, and adds to it the same way', async () => {
    open(gym);
    // Plain, its Add button is in the list, like a timed one's.
    expect(within(screen.getByRole('group', { name: 'Workout' })).getByRole('button', { name: 'Add exercises' })).toBeInTheDocument();
    superset('Barbell Bench Press', 'Barbell Back Squat');
    press('Details: Barbell Back Squat (3 of 3)');
    expect(screen.getByRole('dialog')).toHaveTextContent(/Superset · step\s2\sof\s2/);
    press('Done');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add exercises' }).pop());
    const pills = within(screen.getByRole('group', { name: 'Add to superset or circuit' }));
    expect(pills.getByRole('button', { name: 'On their own' })).toHaveAttribute('aria-pressed', 'true');
    press('Superset', pills);
    press('Cable Row');
    press('Add 1 to Superset');
    expect(box('Circuit').getByRole('button', { name: /^Details: Cable Row/ })).toBeInTheDocument();
  });

  it('takes a step note in a self-paced routine, kept when Timed is switched', async () => {
    open(gym);
    press('Details: Barbell Bench Press (1 of 3)');
    press(/^Add a step note/);
    fireEvent.change(screen.getByLabelText(/^Step note/), { target: { value: 'Slow on the way down' } });
    press('Done');
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Timed' }));
    expect(screen.getByText(/Slow on the way down/)).toBeInTheDocument();
    expect((await saved()).exercises.map((e) => e.note)).toEqual(['Slow on the way down', null, null]);
  });

  // Nate, 2026-12-28: "Exercises" turned into "Workout" as soon as a warm-up was added; "just pick one and keep it consistent".
  it.each([['self-paced', gym], ['timed', two]])('heads the main list of a %s routine Workout, before and after a warm-up is added', (kind, routine) => {
    const headings = () => [...document.querySelectorAll('.routine-section-head')].map((h) => h.textContent);
    open(routine);
    expect(headings()).toEqual(['Workout']);
    press('Add exercises');
    press('Warm-up', within(screen.getByRole('group', { name: 'Add to section' })));
    press('Cable Row');
    press(/^Add 1 to the warm-up/);
    expect(headings()).toEqual(['Warm-up', 'Workout']);
    expect(screen.queryByText('Exercises')).not.toBeInTheDocument();
  });

  it('asks for no number of sets inside a superset, whose rounds are that', () => {
    open(gym);
    superset('Barbell Bench Press', 'Barbell Back Squat');
    press('Details: Barbell Bench Press (2 of 3)');
    expect(screen.getAllByText('Weight and reps (optional)').length).toBeGreaterThan(0);
    const targets = within(screen.getByRole('group', { name: 'Your targets: Barbell Bench Press (2 of 3)' }));
    expect(targets.queryByText('Sets')).not.toBeInTheDocument();
    expect(targets.getByText('Every round')).toBeInTheDocument();
  });
});

describe('RoutineBuilder: tags', () => {
  // Under More options until the person has picked something, then on the page.
  const openTags = () => {
    if (!screen.queryByRole('button', { name: /^Tags / })) fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    fireEvent.click(screen.getByRole('button', { name: /^Tags/ }));
  };
  const sheet = () => screen.getByRole('dialog', { name: 'Tags' });
  const chip = (name) => within(sheet()).getByRole('button', { name });
  const save = async () => {
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    return updateRoutine.mock.calls[0][2];
  };

  beforeEach(() => {
    householdTags = [{ id: 1, name: 'Hotel' }, { id: 2, name: 'HIIT' }];
  });

  it('tells a trainer who sees them', () => {
    useAuth.mockReturnValue({
      account: { defaultUnit: 'lb', membersSeeEveryone: false }, membership: { accountRole: 'OWNER' },
    });
    renderAt('/app/routines/9/edit');
    openTags();
    expect(within(sheet()).getByRole('status')).toHaveTextContent('Clients can see the tags on their own routines and exercises.');
  });

  it("has Huddle's suggestion on already, and saves the ones picked with the routine", async () => {
    renderAt('/app/routines/9/edit');
    expect(screen.queryByRole('button', { name: /^Tags/ })).toBeNull();
    openTags();
    // They are tags like the rest (Nate, 2026-12-27), so the heading says so.
    expect(within(sheet()).getByText('Workout type tags')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'More options' })).toBeNull();
    expect(chip('Upper body Suggested')).toHaveAttribute('aria-pressed', 'true');
    // The household's own are under Huddle's nine, which never show twice.
    expect(within(sheet()).getAllByRole('button', { name: 'HIIT' })).toHaveLength(1);
    fireEvent.click(chip('Hotel'));
    fireEvent.change(within(sheet()).getByLabelText('New tag'), { target: { value: ' Travel ' } });
    fireEvent.click(chip('Add'));
    expect(chip('Travel')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Done'));
    expect(screen.getByRole('button', { name: 'Tags Upper body, Hotel, Travel Edit' })).toBeInTheDocument();
    expect(await save()).toMatchObject({ tags: ['Hotel', 'Travel'] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['tags'] });
  });

  it('takes the suggestion off', async () => {
    renderAt('/app/routines/9/edit');
    openTags();
    fireEvent.click(chip('Upper body Suggested'));
    fireEvent.click(chip('Done'));
    expect(screen.getByRole('button', { name: 'Tags What kind of workout is it? Add' })).toBeInTheDocument();
    expect(await save()).toMatchObject({ tags: [], suggestedTagOff: true });
  });

  it('uses a tag that is there already, in any case, instead of making another', () => {
    renderAt('/app/routines/9/edit');
    openTags();
    for (const typed of ['hotel', 'hiit']) {
      fireEvent.change(within(sheet()).getByLabelText('New tag'), { target: { value: typed } });
      fireEvent.click(chip('Add'));
    }
    expect(__routineStore.draft().tags).toEqual(['Hotel', 'HIIT']);
    expect(within(sheet()).getByLabelText('New tag')).toHaveValue('');
  });

  it('says so at 50 and keeps the name typed', () => {
    const tags = Array.from({ length: 49 }, (_, i) => `Tag ${i}`);
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...push, tags }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/9/edit');
    openTags();
    fireEvent.change(within(sheet()).getByLabelText('New tag'), { target: { value: 'One more' } });
    fireEvent.click(chip('Add'));
    expect(within(sheet()).getByRole('status')).toHaveTextContent('Up to 50 tags on one routine. Take one off to add another.');
    expect(within(sheet()).getByLabelText('New tag')).toHaveValue('One more');
    expect(__routineStore.draft().tags).toHaveLength(49);
  });

  it('is not there on a routine somebody else manages', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...push, family: true, editable: false }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/9/edit');
    expect(screen.queryByRole('button', { name: /^Tags/ })).toBeNull();
  });
});

// Nate, 2027-01-01: the routine and the program's copy of it look the same, and a week can have numbers of its own.
describe('RoutineBuilder: a routine and the program it is in', () => {
  afterEach(() => {
    mockPrograms = [];
  });
  const copy = { ...push, id: 90, programId: 3, listedRoutineId: 9, exercises: push.exercises.map((e, i) => ({ ...e, id: i + 1 })) };
  const program = { id: 3, name: 'Strong Winter', editable: true, workouts: [{ id: 21, week: 2, routineId: 90, targets: [{ stepId: 1, targetWeight: 200 }] }] };

  it('says which program has a copy that stays as it is', () => {
    mockPrograms = [program];
    useRoutines.mockReturnValue({ ...routinesAnswer({ routines: [push, copy], loading: false, refetch: vi.fn() }), everyRoutine: [push, copy] });
    renderAt('/app/routines/9/edit');
    expect(builder()).toHaveTextContent('Strong Winter has its own copy and stays as it is.');
  });

  it('points to the week’s own numbers, and says where a replaced exercise needs its weight', () => {
    mockPrograms = [program];
    useRoutines.mockReturnValue({ ...routinesAnswer({ routines: [push], loading: false, refetch: vi.fn() }), everyRoutine: [push, copy] });
    renderAt('/app/routines/90/edit', { ownNumbersIn: 2 });
    expect(screen.getByRole('link', { name: 'change those in the program' })).toHaveAttribute('href', '/app/routines/program/3/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    fireEvent.click(screen.getByRole('button', { name: /^Replace: / }));
    const sheet = within(screen.getByRole('dialog', { name: 'Replace Barbell Bench Press' }));
    fireEvent.change(sheet.getByRole('textbox', { name: 'Search all exercises' }), { target: { value: 'cable' } });
    fireEvent.click(sheet.getByRole('button', { name: /Cable Row/ }));
    expect(builder()).toHaveTextContent('Week 2 has its own numbers: set the new weight there too.');
  });
});

describe('RoutineBuilder: replacing an exercise', () => {
  it('is on the exercise\u2019s sheet', () => {
    renderAt('/app/routines/9/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace: Barbell Bench Press (1 of 2)' }));
    expect(screen.getByRole('dialog', { name: 'Replace Barbell Bench Press' })).toBeInTheDocument();
  });

  it('is not there on a routine somebody else manages', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...push, family: true, editable: false }], loading: false, refetch: vi.fn() }));
    renderAt('/app/routines/9/edit');
    fireEvent.click(screen.getByRole('button', { name: 'Details: Barbell Bench Press (1 of 2)' }));
    expect(screen.queryByRole('button', { name: /^Replace/ })).toBeNull();
  });
});
