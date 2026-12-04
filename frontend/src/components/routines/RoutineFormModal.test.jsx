import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RoutineFormModal from './RoutineFormModal';
import { createRoutine, updateRoutine } from '../../api/routines';

// Every saved step carries the timed settings (V128), null when the routine has none.
const NO_STEP_SETTINGS = { stepMode: null, targetDurationSeconds: null, restAfterSeconds: null, targetNote: null };

vi.mock('../../api/routines', () => ({ createRoutine: vi.fn(), updateRoutine: vi.fn() }));

// Saving is a Tier-3 write and now goes through useGatedMutation, which composes useRequireOnline
// (for the offline gate) and useUI (for the failure toast). Mocked rather than wrapped in a real
// UIProvider, matching how every other component test here handles UIContext -- ConfirmDialog's is
// the deliberate exception because it drives a real openConfirm cycle.
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast: vi.fn() }) }));
vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));
// The preview's muscles and video have their own tests (ExercisePreview.test.jsx); here only the
// way in and out of it matters, so its content is a stand-in with no context dependencies.
vi.mock('../exercise/ExercisePreview', () => ({
  ExercisePreviewContent: ({ exerciseName }) => <p>Muscles worked by {exerciseName}</p>,
}));

// The "Add exercise" pool defaults to the person's favorites/logged list; typing a search
// reveals the whole catalog. There are no category pills anymore -- categories are per-person.
const personExercises = [
  { id: 1, name: 'Bench Press', isFavorite: true },
  { id: 2, name: 'Squat', isFavorite: true },
  { id: 3, name: 'Bent-Over Row', isFavorite: false },
];

const catalog = [
  { id: 1, name: 'Bench Press' },
  { id: 2, name: 'Squat' },
  { id: 3, name: 'Bent-Over Row' },
  { id: 4, name: 'Cable Fly' },
];

function renderModal(props = {}) {
  return render(
    <RoutineFormModal
      personId={1}
      routine={null}
      personExercises={personExercises}
      catalog={catalog}
      onClose={vi.fn()}
      onSaved={vi.fn()}
      {...props}
    />,
  );
}

describe('RoutineFormModal exercise selection', () => {
  it('shows the person list by default and searches the catalog', () => {
    renderModal();

    // Default: the person's list, split into the same two headings as the Log picker.
    expect(screen.getByText('Favorites')).toBeInTheDocument();
    expect(screen.getByText('Previously Logged')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Bench Press' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Squat' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Bent-Over Row' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cable Fly' })).not.toBeInTheDocument();

    // Searching reveals the whole catalog (incl. non-favorited Cable Fly), rendered as a
    // plain-name list row rather than a "+ Name" chip.
    fireEvent.change(screen.getByPlaceholderText('Search all exercises'), { target: { value: 'ca' } });
    expect(screen.getByRole('button', { name: 'Cable Fly' })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search all exercises'), { target: { value: 'zzz' } });
    expect(screen.getByText('No exercises match "zzz".')).toBeInTheDocument();
  });

  it('keeps an already-added exercise in the picker so it can be added again', () => {
    // This used to assert the opposite: the chip disappeared once added, which is what made a
    // cycling routine (bench, row, bench) unbuildable. A routine is a list of occurrences now.
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));

    expect(screen.getByRole('button', { name: '+ Bench Press' })).toBeInTheDocument();
    expect(screen.getByText('Bench Press')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    expect(screen.getAllByText('Bench Press')).toHaveLength(2);
  });

  it('removes only the copy whose × was tapped', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Squat' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    expect(screen.getAllByText('Bench Press')).toHaveLength(2);

    // Position 1 of 3 -- the FIRST Bench Press. Removing by exercise id (the old behaviour)
    // would have taken both copies with it.
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Bench Press (1 of 3)' }));

    expect(screen.getAllByText('Bench Press')).toHaveLength(1);
    expect(screen.getByText('Squat')).toBeInTheDocument();
  });

  // Pointer/touch dragging goes through dnd-kit, which measures real DOM layout that jsdom
  // never computes -- that path is covered for real in e2e/tests/routines.spec.ts instead. The
  // grip handle's arrow-key path is hand-rolled specifically so it stays real AND testable here
  // (see RoutineFormModal.jsx's file header comment).
  it('reorders one occurrence without disturbing its twin, via the grip handle\'s arrow keys', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Squat' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));

    // Bench, Squat, Bench -> move the last Bench up -> Bench, Bench, Squat.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Bench Press (3 of 3)' }), { key: 'ArrowUp' });

    expect(screen.getByRole('button', { name: 'Remove: Bench Press (1 of 3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove: Bench Press (2 of 3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove: Squat (3 of 3)' })).toBeInTheDocument();
  });

  it('announces a keyboard reorder through the sr-only live region', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Squat' }));

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Squat (2 of 2)' }), { key: 'ArrowUp' });

    expect(screen.getByText('Squat moved to position 1 of 2.')).toBeInTheDocument();
  });

  it('a grip handle at either end of the list ignores the arrow key that would move it out of bounds', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Squat' }));

    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Bench Press (1 of 2)' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reorder: Squat (2 of 2)' }), { key: 'ArrowDown' });

    expect(screen.getByRole('button', { name: 'Remove: Bench Press (1 of 2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove: Squat (2 of 2)' })).toBeInTheDocument();
  });

  it('clears the search box after adding an exercise from search results', () => {
    renderModal();

    const filterInput = screen.getByPlaceholderText('Search all exercises');
    fireEvent.change(filterInput, { target: { value: 'ca' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cable Fly' }));

    expect(filterInput).toHaveValue('');
  });
});

// The preview replaces the form INSIDE the same dialog, so the dialog's own exits (the header's X
// and Escape) are what people reach for to leave it. They must go back to the routine, never close
// it: the half-built routine lives only in this component's state.
describe('RoutineFormModal exercise preview', () => {
  function openPreview(onClose) {
    renderModal({ onClose });
    fireEvent.change(screen.getByPlaceholderText('Routine name (e.g. Push Day)'), { target: { value: 'Push Day' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.change(screen.getByPlaceholderText('Search all exercises'), { target: { value: 'cable' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview exercise' }));
    expect(screen.getByRole('dialog', { name: 'Cable Fly' })).toBeInTheDocument();
  }

  function expectRoutineIntact() {
    expect(screen.getByRole('dialog', { name: 'New routine' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Routine name (e.g. Push Day)')).toHaveValue('Push Day');
    expect(screen.getByRole('button', { name: 'Remove: Bench Press (1 of 1)' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search all exercises')).toHaveValue('cable');
  }

  it('the header X returns to the routine with everything still in it', () => {
    const onClose = vi.fn();
    openPreview(onClose);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).not.toHaveBeenCalled();
    expectRoutineIntact();
  });

  it('Escape returns to the routine with everything still in it', () => {
    const onClose = vi.fn();
    openPreview(onClose);

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Cable Fly' }), { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expectRoutineIntact();
  });

  it('the back link returns to the routine too', () => {
    const onClose = vi.fn();
    openPreview(onClose);

    fireEvent.click(screen.getByRole('button', { name: '← Back to the routine' }));

    expect(onClose).not.toHaveBeenCalled();
    expectRoutineIntact();
  });
});

describe('RoutineFormModal validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createRoutine.mockResolvedValue({ id: 1 });
    updateRoutine.mockResolvedValue({ id: 7 });
  });

  it('shows an error and does not save when the name is blank', async () => {
    const onSaved = vi.fn();
    renderModal({ onSaved });

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    expect(await screen.findByText('Give this routine a name.')).toBeInTheDocument();
    expect(createRoutine).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Routine name (e.g. Push Day)'), { target: { value: 'Push Day' } });
    expect(screen.queryByText('Give this routine a name.')).not.toBeInTheDocument();
  });

  // If the person had scrolled the panel down to browse exercises, a name error rendered at the
  // top was invisible -- saving looked like it silently did nothing. Scrolling the name field
  // into view (jsdom doesn't implement scrollIntoView -- the component guards the call, so this
  // stubs it in rather than asserting a no-op) and focusing it makes the failure visible and lets
  // a keyboard user start fixing it immediately.
  it('scrolls to and focuses the name field when the name is blank', async () => {
    renderModal();
    const nameInput = screen.getByPlaceholderText('Routine name (e.g. Push Day)');
    const scrollIntoView = vi.fn();
    nameInput.scrollIntoView = scrollIntoView;

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    await screen.findByText('Give this routine a name.');
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(nameInput).toHaveFocus();
  });

  it('shows an error and does not save when no exercises are selected', async () => {
    const onSaved = vi.fn();
    renderModal({ onSaved });

    fireEvent.change(screen.getByPlaceholderText('Routine name (e.g. Push Day)'), { target: { value: 'Push Day' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    expect(await screen.findByText('Add at least one exercise.')).toBeInTheDocument();
    expect(createRoutine).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    expect(screen.queryByText('Add at least one exercise.')).not.toBeInTheDocument();
  });

  // Same visibility problem, but the name itself isn't the invalid field here -- the name input
  // is still the scroll target (it sits directly above this error message), but focus must stay
  // off it since there's nothing wrong with what's in it.
  it('scrolls to the name field but does not steal focus when no exercises are selected', async () => {
    renderModal();
    const nameInput = screen.getByPlaceholderText('Routine name (e.g. Push Day)');
    const scrollIntoView = vi.fn();
    nameInput.scrollIntoView = scrollIntoView;

    fireEvent.change(nameInput, { target: { value: 'Push Day' } });
    // Modal autofocuses the name field on open, so it's still focused at this point regardless
    // of what the save handler does -- move focus off it first so the later assertion actually
    // proves the handler didn't refocus it, rather than just observing the autofocus untouched.
    const saveButton = screen.getByRole('button', { name: 'Save routine' });
    saveButton.focus();
    fireEvent.click(saveButton);

    await screen.findByText('Add at least one exercise.');
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(nameInput).not.toHaveFocus();
  });

  it('saves once both a name and an exercise are provided', async () => {
    const onSaved = vi.fn();
    renderModal({ onSaved });

    fireEvent.change(screen.getByPlaceholderText('Routine name (e.g. Push Day)'), { target: { value: 'Push Day' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith(1, { name: 'Push Day', routineType: 'standard', exercises: [{ exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }] }));
    expect(onSaved).toHaveBeenCalled();
  });

  it('saves a repeated exercise once per occurrence, in order', async () => {
    renderModal();

    fireEvent.change(screen.getByPlaceholderText('Routine name (e.g. Push Day)'), { target: { value: 'Cycle' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Bent-Over Row' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    // The backend stores one routine_exercises row per position (sort_order 0/1/2) -- there is
    // no unique index on (routine_id, exercise_id), so the duplicate survives the round trip.
    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith(1, { name: 'Cycle', routineType: 'standard', exercises: [{ exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }, { exerciseId: 3, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }, { exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }] }));
  });

  it('seeds the form from an existing routine that already repeats an exercise', async () => {
    const routine = { id: 7, name: 'Cycle', exercises: [{ exerciseId: 1 }, { exerciseId: 3 }, { exerciseId: 1 }] };
    renderModal({ routine });

    expect(screen.getAllByText('Bench Press')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
    await waitFor(() => expect(updateRoutine).toHaveBeenCalledWith(1, 7, { name: 'Cycle', exercises: [{ exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }, { exerciseId: 3, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }, { exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }] }));
  });
});

// Prescribed targets. These are what make an assigned program mean anything -- a routine whose
// numbers did not travel arrives as a bare list of exercise names.
describe('RoutineFormModal targets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createRoutine.mockResolvedValue({});
    updateRoutine.mockResolvedValue({});
  });

  // The fields are hidden by default (see the next block); these tests exercise them switched on.
  function buildRoutineNamed(name) {
    renderModal({ defaultUnit: 'lb', showTargetInputs: true });
    fireEvent.change(screen.getByPlaceholderText('Routine name (e.g. Push Day)'), { target: { value: name } });
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));
  }

  it('sends a target entered against the row it was typed on', async () => {
    buildRoutineNamed('Squat Day');

    fireEvent.change(screen.getByLabelText(/Target weight/), { target: { value: '185' } });
    fireEvent.change(screen.getByLabelText(/Target reps/), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith(1, {
      name: 'Squat Day',
      routineType: 'standard',
      exercises: [{ exerciseId: 1, targetWeight: 185, targetReps: 5, targetUnit: 'lb', ...NO_STEP_SETTINGS }],
    }));
  });

  // ⚠️ An empty field is NULL, not zero. "No target" and "a target of zero" are different
  // prescriptions -- zero weight is a legitimate bodyweight target -- so reading a cleared field as
  // 0 would silently prescribe one.
  it('sends no target at all when the fields are left blank', async () => {
    buildRoutineNamed('Plain');

    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith(1, {
      name: 'Plain',
      routineType: 'standard',
      exercises: [{ exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, ...NO_STEP_SETTINGS }],
    }));
  });

  // Each half stands alone: "5 reps at whatever you can manage" is a real prescription, and a unit
  // with no weight is noise the database refuses outright.
  it('sends reps alone without inventing a unit', async () => {
    buildRoutineNamed('AMRAP');

    fireEvent.change(screen.getByLabelText(/Target reps/), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save routine' }));

    await waitFor(() => expect(createRoutine).toHaveBeenCalledWith(1, {
      name: 'AMRAP',
      routineType: 'standard',
      exercises: [{ exerciseId: 1, targetWeight: null, targetReps: 8, targetUnit: null, ...NO_STEP_SETTINGS }],
    }));
  });

  // The unit a target was WRITTEN in travels with it. A row loaded from the server keeps its own
  // unit, so changing the account default later cannot reinterpret a number somebody already set.
  it('keeps the unit an existing target was written in', async () => {
    renderModal({
      defaultUnit: 'lb',
      routine: {
        id: 7,
        name: 'Imported',
        exercises: [{ exerciseId: 1, targetWeight: 100, targetReps: 5, targetUnit: 'kg', ...NO_STEP_SETTINGS }],
      },
    });

    // EDIT mode says "Save"; only the create path says "Save routine".
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));

    await waitFor(() => expect(updateRoutine).toHaveBeenCalledWith(1, 7, {
      name: 'Imported',
      exercises: [{ exerciseId: 1, targetWeight: 100, targetReps: 5, targetUnit: 'kg', ...NO_STEP_SETTINGS }],
    }));
  });
});

// The target fields are hidden until the feature is finished. Hiding them must not turn every edit
// into a silent wipe of a target the routine already carries.
describe('RoutineFormModal with target fields hidden (the default)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateRoutine.mockResolvedValue({});
  });

  it('renders no target weight or reps field', () => {
    renderModal({ defaultUnit: 'lb' });
    fireEvent.click(screen.getByRole('button', { name: '+ Bench Press' }));

    expect(screen.getByRole('button', { name: 'Remove: Bench Press (1 of 1)' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Target weight/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Target reps/)).not.toBeInTheDocument();
  });

  it('still sends back a target the routine already had', async () => {
    renderModal({
      defaultUnit: 'lb',
      routine: {
        id: 7,
        name: 'Prescribed',
        exercises: [{ exerciseId: 1, targetWeight: 185, targetReps: 5, targetUnit: 'lb', ...NO_STEP_SETTINGS }],
      },
    });

    fireEvent.change(screen.getByDisplayValue('Prescribed'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));

    await waitFor(() => expect(updateRoutine).toHaveBeenCalledWith(1, 7, {
      name: 'Renamed',
      exercises: [{ exerciseId: 1, targetWeight: 185, targetReps: 5, targetUnit: 'lb', ...NO_STEP_SETTINGS }],
    }));
  });
});

// Timed routines (V127/V128). This editor does not show step settings yet, so the whole job here is
// not to lose them: an edit sends every step's settings back, and a routine read before routine
// types existed is saved WITHOUT a type, so the server keeps whatever it really has.
describe('RoutineFormModal and timed step settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateRoutine.mockResolvedValue({});
  });

  it('sends a timed routine back with its type and every step setting', async () => {
    const bike = { exerciseId: 1, targetWeight: null, targetReps: null, targetUnit: null, stepMode: 'timed', targetDurationSeconds: 300, restAfterSeconds: 60, targetNote: 'level 8' };
    const rows = { exerciseId: 3, targetWeight: null, targetReps: 15, targetUnit: null, stepMode: 'open', targetDurationSeconds: null, restAfterSeconds: 30, targetNote: null };
    renderModal({ routine: { id: 7, name: 'Conditioning', routineType: 'timed', exercises: [bike, rows] } });

    fireEvent.change(screen.getByDisplayValue('Conditioning'), { target: { value: 'Cardio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));

    await waitFor(() => expect(updateRoutine).toHaveBeenCalledWith(1, 7, { name: 'Cardio', routineType: 'timed', exercises: [bike, rows] }));
  });

  it('saves a routine read before routine types existed without a type', async () => {
    renderModal({ routine: { id: 7, name: 'Old cache', exercises: [{ exerciseId: 1 }] } });

    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));

    await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
    expect(updateRoutine.mock.calls[0][2].routineType).toBeUndefined();
  });
});
