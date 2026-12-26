import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { FAVORITE_MUTATION_KEY } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import { clearExerciseIdMap, setExerciseIdMapping } from '../../lib/exerciseIdMap';
import AddEditExerciseModal from './AddEditExerciseModal';
import { addExercise, favoriteExercise, listExercises, listPersonExercises } from '../../api/exercises';
import { useUI } from '../../context/UIContext';

// Categories and setup fields are per-person now, so the modal only collects a name; a new
// exercise is created uncategorized and auto-favorited for the active person so it lands in
// their picker. Wrapped in a QueryClientProvider because creating goes through a durable
// mutation (so an offline OR online create both queue through the same outbox path -- see
// below -- and can never hang Save on a dead-but-reachable backend).
// listExercises/listPersonExercises are mocked too because the modal now reads the catalog and the
// person's list to spot a duplicate before it creates one. Both are ordinary cached reads that
// nothing awaits -- see the duplicate-handling block at the bottom of this file.
vi.mock('../../api/exercises', () => ({
  addExercise: vi.fn(),
  updateExercise: vi.fn(),
  favoriteExercise: vi.fn(),
  unfavoriteExercise: vi.fn(),
  listExercises: vi.fn(),
  listPersonExercises: vi.fn(),
}));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

function lastAddButton() {
  const addButtons = screen.getAllByRole('button', { name: 'Add' });
  return addButtons[addButtons.length - 1];
}

describe('AddEditExerciseModal', () => {
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    addExercise.mockResolvedValue({ id: 7 });
    favoriteExercise.mockResolvedValue({});
    listExercises.mockResolvedValue([]);
    listPersonExercises.mockResolvedValue([]);
    clearExerciseIdMap();
    useUI.mockReturnValue({ showToast });
  });
  afterEach(() => onlineManager.setOnline(true));

  // The measure toggle is the only new decision this feature asks anyone to make, and only when
  // adding their own exercise. It is create-only: the backend has no setter for trackingType,
  // because flipping it would reinterpret every set already logged against the exercise.
  describe('the "Measured in" toggle: Weight & reps, Bodyweight or Time', () => {
    it('creates a timed exercise when Time is chosen, and carries it on the optimistic row', async () => {
      const onSaved = vi.fn();
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Ring Support Hold' } });
      fireEvent.click(screen.getByRole('radio', { name: 'Time' }));
      fireEvent.click(lastAddButton());

      // ⚠️ The optimistic row must carry the real choice, not a hardcoded 'strength'. It is what
      // the Log screen reads while the create is still queued -- a wrong value there shows a Reps
      // stepper for a timed exercise and logs reps against it, which the backend rejects with a
      // 400 on sync. A 4xx is terminal for a durable write, so those sets would be destroyed.
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ring Support Hold', trackingType: 'duration', optimistic: true }),
      );

      await waitFor(() =>
        expect(addExercise).toHaveBeenCalledWith({
          name: 'Ring Support Hold',
          idempotencyKey: expect.any(String),
          trackingType: 'duration',
          // Time is "added weight" by nature: a vest on a hold.
          loadType: 'bodyweight',
        }),
      );
    });

    // No guessing from the name (decided 2026-11-24): most custom exercises are the gym's odd
    // machine, and a wrong guess is worse than a predictable default.
    it('defaults to Weight & reps', () => {
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);
      expect(screen.getByRole('radio', { name: 'Weight & reps' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Bodyweight' })).not.toBeChecked();
      expect(screen.getByRole('radio', { name: 'Time' })).not.toBeChecked();
    });

    // Three separate options, not one wrapped row: each choice is its own radio in one group, and
    // says what it is for. Structure only -- whether a label FITS is a font question jsdom can't answer.
    it('offers the three measures as separate radios, each with its examples as a description', () => {
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);
      const group = screen.getByRole('radiogroup', { name: 'Measured in' });
      const radios = within(group).getAllByRole('radio');
      expect(radios.map((r) => r.closest('label').className)).toEqual([
        'measure-option pressable is-selected',
        'measure-option pressable',
        'measure-option pressable',
      ]);
      expect(screen.getByRole('radio', { name: 'Weight & reps' })).toHaveAccessibleDescription('e.g. barbell, dumbbells, a machine');
      expect(screen.getByRole('radio', { name: 'Bodyweight' })).toHaveAccessibleDescription('e.g. pull-ups, push-ups, dips');
      expect(screen.getByRole('radio', { name: 'Time' })).toHaveAccessibleDescription('e.g. planks, wall sits, dead hangs');
    });

    it('creates a bodyweight exercise when Bodyweight is chosen, on the optimistic row too', async () => {
      const onSaved = vi.fn();
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Ring Dip' } });
      fireEvent.click(screen.getByRole('radio', { name: 'Bodyweight' }));
      fireEvent.click(lastAddButton());

      // The Log screen reads this temp row while the create is queued, offline for the whole outage.
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ring Dip', trackingType: 'strength', loadType: 'bodyweight', optimistic: true }),
      );
      await waitFor(() =>
        expect(addExercise).toHaveBeenCalledWith({
          name: 'Ring Dip',
          idempotencyKey: expect.any(String),
          trackingType: 'strength',
          loadType: 'bodyweight',
        }),
      );
    });

    it('is not offered when renaming -- the measure is fixed once sets exist against it', () => {
      renderWithQuery(
        <AddEditExerciseModal exercise={{ id: 3, name: 'Plank' }} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />,
      );
      expect(screen.queryByRole('radiogroup', { name: 'Measured in' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Muscles worked' })).toBeNull();
    });
  });

  it('creates an exercise optimistically -- Save closes immediately with a temp exercise, never awaiting the network', async () => {
    const onSaved = vi.fn();
    renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

    fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Cable Row' } });
    fireEvent.click(lastAddButton());

    // onSaved fires synchronously with an optimistic exercise -- this is what keeps Save from ever
    // hanging against a dead-but-reachable (lie-fi) backend.
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cable Row', optimistic: true }));

    // The durable create still replays in the background through the shared outbox mutation and
    // auto-favorites once it syncs.
    await waitFor(() =>
      expect(addExercise).toHaveBeenCalledWith({
        name: 'Cable Row',
        idempotencyKey: expect.any(String),
        trackingType: 'strength',
        loadType: 'external',
      }),
    );
    await waitFor(() => expect(favoriteExercise).toHaveBeenCalledWith(5, 7));
  });

  it('shows an error and does not save when the name is blank', async () => {
    const onSaved = vi.fn();
    renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

    fireEvent.click(lastAddButton());

    expect(await screen.findByText('Enter an exercise name.')).toBeInTheDocument();
    expect(addExercise).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Cable Row' } });
    expect(screen.queryByText('Enter an exercise name.')).not.toBeInTheDocument();
  });

  // requireSyncedExercise is what the Routines form passes: its own save sends the created
  // exercise's id straight into a non-durable, non-idempotent createRoutine/updateRoutine call, so
  // it needs a REAL synced id and can't accept the optimistic temp-id path above.
  describe('requireSyncedExercise (e.g. the Routines form)', () => {
    it('awaits the network and closes with the real created exercise', async () => {
      const onSaved = vi.fn();
      renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} requireSyncedExercise onClose={vi.fn()} onSaved={onSaved} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Cable Row' } });
      fireEvent.click(lastAddButton());

      await waitFor(() =>
        expect(addExercise).toHaveBeenCalledWith({ name: 'Cable Row', trackingType: 'strength', loadType: 'external' }),
      );
      await waitFor(() => expect(favoriteExercise).toHaveBeenCalledWith(5, 7));
      expect(onSaved).toHaveBeenCalledWith({ id: 7 });
    });

    it('shows a toast and leaves the modal open (button re-enabled) instead of hanging when the create fails', async () => {
      addExercise.mockRejectedValue(new Error('network error'));
      const onSaved = vi.fn();
      renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} requireSyncedExercise onClose={vi.fn()} onSaved={onSaved} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Cable Row' } });
      fireEvent.click(lastAddButton());

      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith("Couldn't create it. Check your connection and try again.", { tone: 'error' }),
      );
      expect(onSaved).not.toHaveBeenCalled();
      // The button's accessible name reverts to "Add" once `saving` clears (it shows a spinner with
      // the label hidden while saving) -- wait for that rather than asserting synchronously right
      // after the toast, since the catch and the `finally` that clears `saving` land in the same
      // microtask but the DOM update reaching the accessibility tree can trail by a render.
      await waitFor(() => expect(lastAddButton()).not.toBeDisabled());
    });

    it('shows a "needs a connection" toast and never attempts the request while offline', () => {
      onlineManager.setOnline(false);
      const onSaved = vi.fn();
      renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} requireSyncedExercise onClose={vi.fn()} onSaved={onSaved} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Cable Row' } });
      fireEvent.click(lastAddButton());

      expect(showToast).toHaveBeenCalledWith('You need a connection to do that.', { tone: 'info' });
      expect(addExercise).not.toHaveBeenCalled();
      expect(onSaved).not.toHaveBeenCalled();
    });
  });

  // Adding an exercise that already exists used to silently make a second one, indistinguishable
  // from the first everywhere the app renders a bare name. The modal now says so BEFORE they
  // commit -- an exercise they already have is not an error, it is the thing they were reaching
  // for. Resolution logic and its own edge cases live in utils/exerciseDuplicates.test.js; this
  // block covers the wiring.
  describe('duplicate handling', () => {
    const benchPress = { id: 42, name: 'Bench Press', trackingType: 'strength', isGlobal: true };

    it('offers to OPEN an exercise that already exists, and creates nothing', async () => {
      listExercises.mockResolvedValue([benchPress]);
      const onSaved = vi.fn();
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });

      const openButton = await screen.findByRole('button', { name: 'Open Bench Press' });
      expect(screen.getByText('You already have this exercise.')).toBeInTheDocument();
      fireEvent.click(openButton);

      // Handed the EXISTING row, so LogTab selects a real, already-synced exercise.
      expect(onSaved).toHaveBeenCalledWith(benchPress);
      expect(addExercise).not.toHaveBeenCalled();
    });

    it('matches case-insensitively, the same way the server does', async () => {
      listExercises.mockResolvedValue([benchPress]);
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'bench press' } });
      expect(await screen.findByRole('button', { name: 'Open Bench Press' })).toBeInTheDocument();
    });

    it('favorites the exercise it opened, so it lands in that person\u2019s picker', async () => {
      listExercises.mockResolvedValue([benchPress]);
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Bench Press' }));

      // Mirrors what the create path's auto-favorite does -- "add this exercise" means they expect
      // to find it in their picker afterwards. Durable, so it queues offline like any other write.
      await waitFor(() => expect(favoriteExercise).toHaveBeenCalledWith(5, 42));
    });

    it('does not re-favorite an exercise already in that list', async () => {
      listExercises.mockResolvedValue([benchPress]);
      listPersonExercises.mockResolvedValue([{ ...benchPress, isFavorite: true }]);
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Bench Press' }));

      // Flush a macrotask so the durable mutation would definitely have reached its mutationFn --
      // a bare synchronous assertion here would pass even with the guard removed.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(favoriteExercise).not.toHaveBeenCalled();
    });

    it('never dispatches a favorite against a still-queued TEMP exercise', async () => {
      // That exercise's own queued create already auto-favorites, so this would be a redundant
      // DEPENDENT write on an unmapped temp id -- and requireResolvedExerciseId throws a
      // status-less (infinitely retryable) error for those. The outbox scope is strictly serial, so
      // if the create ever died on a definitive 4xx it would wedge the whole outbox.
      listExercises.mockResolvedValue([
        { id: 'temp-exercise-abc', name: 'Zercher Squat', trackingType: 'strength', isGlobal: false, optimistic: true },
      ]);
      const onSaved = vi.fn();
      const { queryClient } = renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Zercher Squat' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Zercher Squat' }));

      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'temp-exercise-abc' }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      // Asserted against the mutation CACHE, not against favoriteExercise: requireResolvedExerciseId
      // throws on an unmapped temp id before the api call is ever reached, so `favoriteExercise` not
      // having been called is true whether or not the write was dispatched. What must not exist is
      // the queued mutation itself -- that is the thing that would wedge the serial outbox.
      const favorites = queryClient
        .getMutationCache()
        .getAll()
        .filter((m) => m.options.mutationKey?.[0] === FAVORITE_MUTATION_KEY[0]);
      expect(favorites).toHaveLength(0);
      expect(addExercise).not.toHaveBeenCalled();
    });

    it('suffixes the new exercise with its measure when the name clashes on the other measure', async () => {
      listExercises.mockResolvedValue([{ id: 9, name: 'Plank', trackingType: 'strength', isGlobal: false }]);
      const onSaved = vi.fn();
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Plank' } });
      fireEvent.click(screen.getByRole('radio', { name: 'Time' }));

      // Previewed before they commit, so the name they end up with is never a surprise.
      expect(
        await screen.findByText('You have a Plank measured in Reps. This one saves as Plank (Time).'),
      ).toBeInTheDocument();
      fireEvent.click(lastAddButton());

      // Both the optimistic row and the queued create carry the suffixed name -- they must agree,
      // or the picker shows one name and the synced exercise another.
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ name: 'Plank (Time)', trackingType: 'duration' }));
      await waitFor(() =>
        expect(addExercise).toHaveBeenCalledWith({
          name: 'Plank (Time)',
          idempotencyKey: expect.any(String),
          trackingType: 'duration',
          loadType: 'bodyweight',
        }),
      );
    });

    it('opens an existing exercise for the Routines caller too, with no network call at all', async () => {
      // requireSyncedExercise needs a real, synced id because createRoutine cannot replay against a
      // temp one. An exercise that already exists always has one, so this path skips the gate.
      listExercises.mockResolvedValue([benchPress]);
      const onSaved = vi.fn();
      renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} requireSyncedExercise onClose={vi.fn()} onSaved={onSaved} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Bench Press' }));

      expect(onSaved).toHaveBeenCalledWith(benchPress);
      expect(addExercise).not.toHaveBeenCalled();
    });

    it('puts the opened exercise in the picker immediately, without waiting for the favorite to sync', async () => {
      // FAVORITE has no onMutate, only an invalidation -- and an invalidation is a no-op while
      // paused. Without the optimistic write, "I added it and it isn't in my list" would be true
      // offline and false online, which is a connectivity-shaped difference in a flow that must not
      // have one. Asserted through the CACHE rather than a spy: a spy on invalidateQueries passes
      // just as happily on a key nothing observes.
      listExercises.mockResolvedValue([benchPress]);
      const { queryClient } = renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />,
      );
      // The person's list must already exist -- the modal deliberately declines to BUILD it.
      await waitFor(() => expect(queryClient.getQueryData(queryKeys.personExercises(5))).toBeDefined());

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Bench Press' }));

      const listed = queryClient.getQueryData(queryKeys.personExercises(5)).find((e) => e.id === 42);
      expect(listed).toBeDefined();
      expect(listed.isFavorite).toBe(true);
    });

    it('patches the row this person already has under its TEMP id, instead of adding a second', async () => {
      // The catalog and the person's list are separate queries refetched by separate requests, so
      // they do not flip temp -> real in lockstep. Matching by raw id misses the temp row and
      // appends a second one -- two identically-named chips in the picker, i.e. exactly the defect
      // this feature exists to prevent. It surfaced as a flaky lower e2e:
      // exercise-duplicates.spec.ts's "a third attempt at an already-suffixed name" found 2
      // elements where it expected 1.
      const tempId = 'temp-exercise-ringhold';
      setExerciseIdMapping(tempId, 42);
      listExercises.mockResolvedValue([benchPress]); // catalog: real id
      listPersonExercises.mockResolvedValue([
        { id: tempId, name: 'Bench Press', trackingType: 'strength', isGlobal: false, isFavorite: false, tags: [] },
      ]);
      const { queryClient } = renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />,
      );
      await waitFor(() => expect(queryClient.getQueryData(queryKeys.personExercises(5))).toBeDefined());

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Bench Press' }));

      const rows = queryClient.getQueryData(queryKeys.personExercises(5));
      expect(rows).toHaveLength(1);
      expect(rows[0].isFavorite).toBe(true);
    });

    it('does not invent the person list when it has never been fetched', async () => {
      // Same rule as CREATE_EXERCISE's onSettled: building the entry here would leave a picker whose
      // only member is this one exercise, stamped fresh, for as long as nothing refetches it.
      listExercises.mockResolvedValue([benchPress]);
      listPersonExercises.mockImplementation(() => new Promise(() => {}));
      const { queryClient } = renderWithQuery(
        <AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Open Bench Press' }));

      expect(queryClient.getQueryData(queryKeys.personExercises(5))).toBeUndefined();
    });

    it('bounds the button label so a very long name cannot become a paragraph', async () => {
      // Names allow 200 characters and this modal is 340px wide. The visible text is truncated and
      // the accessible name matches it -- an aria-label carrying the full name would differ visibly
      // from the label (WCAG 2.5.3).
      const longName = 'Single Arm Half Kneeling Landmine Press';
      listExercises.mockResolvedValue([{ id: 43, name: longName, trackingType: 'strength', isGlobal: false }]);
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: longName } });

      expect(await screen.findByRole('button', { name: 'Open Single Arm Half Kneeling Landmin…' })).toBeInTheDocument();
    });

    it('caps the name field at the length the column can hold', () => {
      // exercises.name is NVARCHAR(200) with no @Size on the request, so a longer name is a 500 --
      // and a 5xx retries forever, wedging the serial outbox.
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);
      expect(screen.getByPlaceholderText('Exercise name')).toHaveAttribute('maxlength', '200');
    });

    it('leaves renaming alone -- no duplicate note, no Open button', async () => {
      listExercises.mockResolvedValue([benchPress]);
      renderWithQuery(
        <AddEditExerciseModal exercise={{ id: 3, name: 'Incline Press' }} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />,
      );

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Bench Press' } });

      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument());
      expect(screen.queryByText('You already have this exercise.')).toBeNull();
    });
  });

  // Muscles worked: optional, create-only, and carried everywhere the exercise is before its
  // create syncs -- the temp row (what the strip reads offline) and the queued create.
  describe('muscles worked', () => {
    it('prefills from the closest library exercise and sends the picked muscles', async () => {
      listExercises.mockResolvedValue([
        { id: 1, name: 'Barbell Back Squat', isGlobal: true, primaryMuscles: ['quads', 'glutes'], secondaryMuscles: ['hamstrings'] },
        { id: 2, name: 'Barbell Bench Press', isGlobal: true, primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] },
      ]);
      const onSaved = vi.fn();
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={onSaved} />);

      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Zercher Squat' } });
      // Folded to one row that already says what the suggestion picked, and where it came from.
      const row = screen.getByRole('button', { name: 'Muscles worked' });
      await waitFor(() =>
        expect(row).toHaveAccessibleDescription('Quads and Glutes · helped by Hamstrings Suggested from Barbell Back Squat'),
      );
      expect(row).toHaveAttribute('aria-expanded', 'false');
      // Nothing of the picker is drawn until it is asked for.
      expect(screen.queryByRole('button', { name: 'Legs' })).toBeNull();

      fireEvent.click(row);
      expect(row).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('button', { name: 'Legs' })).toHaveAccessibleDescription(
        'Primary: Glutes, Quads. Secondary: Hamstrings.',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Legs' }));
      expect(screen.getByRole('button', { name: 'Quads: primary' })).toBeInTheDocument();

      // Taking hamstrings off: secondary -> not worked. Once touched, the choice is theirs, and the
      // row stops calling it a suggestion.
      fireEvent.click(screen.getByRole('button', { name: 'Hamstrings: secondary' }));
      expect(screen.queryByText(/Suggested from/)).toBeNull();
      expect(row).toHaveAccessibleDescription('Glutes and Quads');

      // Folding it again keeps the choice.
      fireEvent.click(row);
      expect(row).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByText('Glutes and Quads')).toBeInTheDocument();
      fireEvent.click(lastAddButton());

      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ primaryMuscles: ['glutes', 'quads'], secondaryMuscles: [], optimistic: true }),
      );
      await waitFor(() =>
        expect(addExercise).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'Zercher Squat', primaryMuscles: ['glutes', 'quads'], secondaryMuscles: [] }),
        ),
      );
    });

    it('cycles a chip through primary, secondary and back to not worked', () => {
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);
      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Mystery Move' } });
      expect(screen.getByRole('button', { name: 'Muscles worked' })).toHaveAccessibleDescription('Not set (optional)');
      fireEvent.click(screen.getByRole('button', { name: 'Muscles worked' }));
      fireEvent.click(screen.getByRole('button', { name: 'Chest and arms' }));
      fireEvent.click(screen.getByRole('button', { name: 'Chest: not worked' }));
      fireEvent.click(screen.getByRole('button', { name: 'Chest: primary' }));
      fireEvent.click(screen.getByRole('button', { name: 'Chest: secondary' }));
      expect(screen.getByRole('button', { name: 'Chest: not worked' })).toBeInTheDocument();
    });

    it('sums up a primary and a secondary pick on the folded row', () => {
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={vi.fn()} onSaved={vi.fn()} />);
      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Mystery Move' } });
      const row = screen.getByRole('button', { name: 'Muscles worked' });
      fireEvent.click(row);
      fireEvent.click(screen.getByRole('button', { name: 'Chest and arms' }));
      fireEvent.click(screen.getByRole('button', { name: 'Chest: not worked' }));
      fireEvent.click(screen.getByRole('button', { name: 'Triceps: not worked' }));
      fireEvent.click(screen.getByRole('button', { name: 'Triceps: primary' }));
      expect(row).toHaveAccessibleDescription('Chest · helped by Triceps');
    });
  });

  // The picture: optional, create-only here, prefilled like the muscles, and carried on the temp row
  // and the queued create.
  describe('picture', () => {
    const LIBRARY = [
      { id: 1, name: 'Air Squat', isGlobal: true, imageKey: 'air-squat' },
      { id: 2, name: 'Barbell Back Squat', isGlobal: true, imageKey: 'barbell-back-squat' },
      { id: 3, name: 'Kettlebell Swing', isGlobal: true, imageKey: 'kettlebell-swing' },
    ];
    async function open(name) {
      listExercises.mockResolvedValue(LIBRARY);
      const onSaved = vi.fn();
      const onClose = vi.fn();
      renderWithQuery(<AddEditExerciseModal exercise={null} personId={5} onClose={onClose} onSaved={onSaved} />);
      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: name } });
      return { onSaved, onClose, row: screen.getByRole('button', { name: 'Picture' }) };
    }

    it('fills in the closest drawing and saves it with a plain Add', async () => {
      const { onSaved, row } = await open('Strict form barbell squat');
      await waitFor(() => expect(row).toHaveAccessibleDescription('Barbell Back Squat Suggested from the name'));
      fireEvent.click(lastAddButton());
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ imageKey: 'barbell-back-squat', optimistic: true }));
      await waitFor(() => expect(addExercise).toHaveBeenCalledWith(expect.objectContaining({ imageKey: 'barbell-back-squat' })));
    });

    it('keeps a picture that was chosen when the name changes, and hands focus back to the row', async () => {
      const { onSaved, row } = await open('Strict form barbell squat');
      await waitFor(() => expect(row).toHaveAccessibleDescription(/Barbell Back Squat/));
      fireEvent.click(row);
      expect(screen.getByRole('heading', { name: 'Choose a picture' })).toBeInTheDocument();
      const best = within(screen.getByRole('group', { name: 'Best matches' }));
      expect(best.getByRole('button', { name: 'Barbell Back Squat' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Initials' }));

      expect(row).toHaveFocus();
      expect(row).toHaveAccessibleDescription('Initials');
      fireEvent.change(screen.getByPlaceholderText('Exercise name'), { target: { value: 'Kettlebell swings slow' } });
      expect(row).toHaveAccessibleDescription('Initials');
      fireEvent.click(lastAddButton());
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ imageKey: 'icon-initials' }));
    });

    it('searches the drawings, and still offers the icons when none match', async () => {
      const { row } = await open('Strict form barbell squat');
      await waitFor(() => expect(row).toHaveAccessibleDescription(/Barbell Back Squat/));
      fireEvent.click(row);
      fireEvent.change(screen.getByPlaceholderText('Search pictures'), { target: { value: 'swing' } });
      expect(within(screen.getByRole('group', { name: 'Matching pictures' })).getAllByRole('button')).toHaveLength(1);
      fireEvent.change(screen.getByPlaceholderText('Search pictures'), { target: { value: 'zzz' } });
      expect(screen.getByText(/No drawing matches that/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Kettlebell' })).toBeInTheDocument();
    });

    it('goes back to the form on X or Escape, never closing it', async () => {
      const { onClose, row } = await open('Strict form barbell squat');
      fireEvent.click(row);
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.getByRole('heading', { name: 'Add exercise' })).toBeInTheDocument();
      fireEvent.click(row);
      fireEvent.keyDown(document.activeElement, { key: 'Escape' });
      expect(screen.getByPlaceholderText('Exercise name')).toHaveValue('Strict form barbell squat');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('sends no picture when nothing is close and none was chosen', async () => {
      const { row } = await open('Qwerty Zorp');
      expect(row).toHaveAccessibleDescription('None chosen (optional)');
      fireEvent.click(lastAddButton());
      await waitFor(() => expect(addExercise).toHaveBeenCalled());
      expect(addExercise.mock.calls[0][0].imageKey).toBeUndefined();
    });
  });
});
