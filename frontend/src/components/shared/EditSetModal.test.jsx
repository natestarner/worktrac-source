import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { LOG_SET_MUTATION_KEY } from '../../lib/queryClient';
import { editSet, logLiveSet } from '../../api/sets';
import EditSetModal from './EditSetModal';

// EditSetModal reads its step sizes from the person's own preference (useStepperIncrements ->
// useAuth), so this bare render needs a people list. No weightIncrement/durationIncrementSeconds on
// the row on purpose: that is the older-snapshot shape, and it must fall back to the defaults the
// steps were hardcoded to before they became a preference (2.5 / 5s).
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ people: [{ id: 7, name: 'Nate' }], refreshPeople: vi.fn() }),
}));

vi.mock('../../api/sets', () => ({
  editSet: vi.fn(),
  deleteSet: vi.fn(),
  logLiveSet: vi.fn(),
  logSetIntoSession: vi.fn(),
}));

function dispatchLogSet(client, tempId, overrides = {}) {
  const observer = new MutationObserver(client, {
    ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
    mutationKey: LOG_SET_MUTATION_KEY,
  });
  observer
    .mutate({
      mode: 'live', personId: 7, sessionId: 101, exerciseId: 1, unit: 'lb', weight: 135, reps: 5,
      tempId, idempotencyKey: `idem-${tempId}`, clientLoggedAt: 't', ...overrides,
    })
    .catch(() => {});
}

function pendingMutations(client) {
  return client.getMutationCache().getAll().filter((m) => m.state.status === 'pending');
}

describe('EditSetModal', () => {
  const onClose = vi.fn();
  const onSaved = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    editSet.mockResolvedValue({});
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 101 }, set: { id: 999 } });
    onlineManager.setOnline(true);
  });

  afterEach(() => onlineManager.setOnline(true));

  it('editing an already-synced set queues the durable EDIT_SET write with the corrected values', async () => {
    const set = { id: 55, weight: 135, reps: 5, unit: 'lb' };
    renderWithQuery(<EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />);

    fireEvent.click(screen.getAllByText('+')[0]); // weight stepper's "+", first of the two
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(editSet).toHaveBeenCalledWith(55, { weight: 137.5, reps: 5, durationSeconds: null }));
    expect(onSaved).toHaveBeenCalled();
  });

  // Before WeightRepsStepper's value became a real input, this modal never wired up its
  // tap-to-edit affordance at all -- correcting a set here meant mashing "+"/"-" one click per
  // unit, with no way to type an exact number. Both fields now get it for free from the shared
  // component.
  it('editing the weight by typing an exact value (not just +/-)', async () => {
    const set = { id: 55, weight: 135, reps: 5, unit: 'lb' };
    renderWithQuery(<EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />);

    const weightInput = screen.getByLabelText('Weight (lb)');
    fireEvent.focus(weightInput);
    fireEvent.change(weightInput, { target: { value: '225' } });
    fireEvent.blur(weightInput);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(editSet).toHaveBeenCalledWith(55, { weight: 225, reps: 5, durationSeconds: null }));
    expect(onSaved).toHaveBeenCalled();
  });

  it.each([
    ['Weight (lb)', 'Enter a weight', '140', { weight: 140, reps: 5 }],
    ['Reps', 'Enter reps', '3', { weight: 135, reps: 3 }],
  ])('an emptied %s asks for its number instead of saving 0', async (label, ask, typed, saved) => {
    const set = { id: 55, weight: 135, reps: 5, unit: 'lb' };
    renderWithQuery(<EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />);
    const box = screen.getByLabelText(label);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.getByRole('button', { name: ask })).toBeDisabled();
    fireEvent.blur(box);
    expect(screen.getByRole('button', { name: ask })).toBeDisabled();
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: typed } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(editSet).toHaveBeenCalledWith(55, { ...saved, durationSeconds: null }));
  });

  // A screen reader can press Save with the box still focused: the old number was saved.
  it('never saves the old number while a new one is still being typed', async () => {
    const set = { id: 55, weight: 135, reps: 5, unit: 'lb' };
    renderWithQuery(<EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />);
    const box = screen.getByLabelText('Weight (lb)');
    act(() => box.focus());
    fireEvent.change(box, { target: { value: '140' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(editSet).toHaveBeenCalledWith(55, { weight: 140, reps: 5, durationSeconds: null }));
  });

  it('+ and - on an emptied box step from the number the set was logged with', () => {
    const set = { id: 55, weight: 135, reps: 5, unit: 'lb' };
    renderWithQuery(<EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />);
    const box = screen.getByLabelText('Reps');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByTitle('Increase Reps'));
    expect(box).toHaveValue('6');
  });

  it('emptied added weight on a bodyweight move saves none', async () => {
    const set = { id: 55, weight: 25, reps: 5, unit: 'lb' };
    renderWithQuery(
      <EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} loadType="bodyweight" onClose={onClose} onSaved={onSaved} />,
    );
    const box = screen.getByLabelText('Added (lb)');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    expect(box).toHaveValue('0');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(editSet).toHaveBeenCalledWith(55, { weight: 0, reps: 5, durationSeconds: null }));
  });

  // Editing a not-yet-synced set used to remove and re-dispatch its pending create -- which always
  // re-registered at the end of the shared outbox scope's array (reordering it out from under any
  // write already queued behind it) and, under lie-fi, risked the backend's idempotency dedup
  // silently discarding the edit if the create had already reached the server. It's now a
  // genuinely separate EDIT_SET write targeting the create's tempId, leaving the create itself
  // completely untouched -- see offlineSetEdits.js and queryClient.js's requireResolvedSetId.
  it('editing a not-yet-synced (optimistic) set queues a genuinely separate EDIT_SET write, without removing or recreating the create', async () => {
    const set = { id: 'temp-a', weight: 135, reps: 5, unit: 'lb', optimistic: true };
    const { queryClient } = renderWithQuery(
      <EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />,
    );
    onlineManager.setOnline(false);
    dispatchLogSet(queryClient, 'temp-a');
    await waitFor(() => expect(pendingMutations(queryClient)).toHaveLength(1));
    const [createBefore] = pendingMutations(queryClient);

    fireEvent.click(screen.getAllByText('+')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // Both the original create (still paused) and a new, separate EDIT_SET write (also paused,
    // targeting the create's tempId) are now queued.
    await waitFor(() => expect(pendingMutations(queryClient)).toHaveLength(2));
    const [create, edit] = pendingMutations(queryClient);
    // Same object, not a remove+recreate -- this is the actual ordering guarantee: the create
    // never left its slot in the shared outbox scope, so it can't be pushed out of enqueue order.
    expect(create).toBe(createBefore);
    expect(create.options.mutationKey[0]).toBe('logSet');
    expect(edit.options.mutationKey[0]).toBe('editSet');
    expect(edit.state.variables).toMatchObject({ setId: 'temp-a', weight: 137.5, reps: 5 });
    expect(editSet).not.toHaveBeenCalled(); // still paused offline, neither write has dispatched yet
    expect(onSaved).toHaveBeenCalled();
  });

  it("patches the pending create's display (pre-session, no sessionSets row yet) so the edited values show immediately", async () => {
    const set = { id: 'temp-b', weight: 135, reps: 5, unit: 'lb', optimistic: true };
    // No sessionId -- the very first set of a brand-new offline workout, before a session exists.
    const { queryClient } = renderWithQuery(
      <EditSetModal set={set} personId={7} exerciseId={1} sessionId={null} onClose={onClose} onSaved={onSaved} />,
    );
    onlineManager.setOnline(false);
    dispatchLogSet(queryClient, 'temp-b', { sessionId: null });
    await waitFor(() => expect(pendingMutations(queryClient)).toHaveLength(1));

    fireEvent.click(screen.getAllByText('+')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // The create's OWN displayed variables reflect the edit immediately (this is what
    // pendingBeforeSession in ExerciseDetail.jsx reads for a pre-session row) -- even though the
    // create still commits its original values once it syncs (see the previous test).
    const create = pendingMutations(queryClient).find((m) => m.options.mutationKey[0] === 'logSet');
    expect(create.state.variables).toMatchObject({ weight: 137.5, reps: 5 });
  });

  it('patches the sessionSets cache row in place so the new value shows without waiting for sync', async () => {
    const set = { id: 55, weight: 135, reps: 5, unit: 'lb' };
    const { queryClient } = renderWithQuery(<EditSetModal set={set} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />);
    const { queryKeys } = await import('../../api/queryKeys');
    queryClient.setQueryData(queryKeys.sessionSets(101, 1), [{ id: 55, weight: 135, reps: 5, unit: 'lb' }]);

    fireEvent.click(screen.getAllByText('+')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(queryClient.getQueryData(queryKeys.sessionSets(101, 1))).toEqual([
      { id: 55, weight: 137.5, reps: 5, durationSeconds: null, unit: 'lb' },
    ]);
  });

  // Editing a HOLD. The Time stepper's floor lives on Save, never on the controls -- both of them
  // can reach 0:00, and neither rounds a number up behind you.
  describe('a duration-tracked set', () => {
    const hold = { id: 55, weight: 0, reps: 0, durationSeconds: 30, unit: 'lb' };

    function renderHold() {
      return renderWithQuery(
        <EditSetModal set={hold} personId={7} exerciseId={1} sessionId={101} onClose={onClose} onSaved={onSaved} />,
      );
    }
    // The Time stepper is the second of the two rows, so its +/- are the second of each pair.
    const decTime = () => screen.getAllByTitle('Decrease Time')[0];

    it('shows the hold as m:ss against a Time label, not as reps', () => {
      renderHold();

      expect(screen.getByLabelText('Time')).toHaveValue('0:30');
      expect(screen.queryByLabelText('Reps')).toBeNull();
    });

    // The bug this covers: - used to clamp at MIN_HOLD_SECONDS, so stepping off the bottom parked
    // on 0:01 and the last press did nothing. 0:01 sitting in the field reads as a deliberate
    // one-second hold. Same rule as the log screen's - button.
    it('steps the time down to 0:00 instead of parking on 0:01', () => {
      renderHold();
      const time = screen.getByLabelText('Time');

      fireEvent.click(decTime()); // 0:30 -> 0:25
      expect(time).toHaveValue('0:25');

      for (let i = 0; i < 5; i += 1) fireEvent.click(decTime());
      expect(time).toHaveValue('0:00');
    });

    // An already-logged set has no blank to fall back on the way the log screen's draft does, so
    // 0:00 here is simply not saveable -- durationSeconds is @Min(1), and a definitive 4xx ends a
    // durable write's retries for good. Refusing is honest; rounding it up to 0:01 behind your
    // back would not be.
    it('disables Save at 0:00 rather than rounding the hold up', () => {
      renderHold();

      for (let i = 0; i < 6; i += 1) fireEvent.click(decTime());

      expect(screen.getByLabelText('Time')).toHaveValue('0:00');
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    // ...and it is a dead end you can walk back out of, which is what makes refusing acceptable.
    it('re-enables Save as soon as the hold is stepped back up', async () => {
      renderHold();

      for (let i = 0; i < 6; i += 1) fireEvent.click(decTime());
      fireEvent.click(screen.getAllByTitle('Increase Time')[0]);

      const save = screen.getByRole('button', { name: 'Save' });
      expect(save).toBeEnabled();
      fireEvent.click(save);

      await waitFor(() => expect(editSet).toHaveBeenCalledWith(55, { weight: 0, reps: 0, durationSeconds: 5 }));
    });
  });
});


describe('EditSetModal negative values', () => {
  // Same reasoning as the log screen: EditSetRequest declares @DecimalMin("0") / @Min(0), so a
  // negative reaches the server as a 400 -- and a definitive 4xx permanently DISCARDS a durable
  // write rather than bouncing it back to be fixed. The correction would simply vanish.
  it('does not take a typed negative weight', async () => {
    renderWithQuery(
      <EditSetModal
        set={{ id: 55, weight: 135, reps: 5, unit: 'lb' }}
        personId={7}
        exerciseId={1}
        exerciseName="Bench Press"
        sessionId={101}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Weight (lb)');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-50' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(editSet).toHaveBeenCalledWith(55, { weight: 135, reps: 5, durationSeconds: null }),
    );
  });

  it('does not take typed negative reps', async () => {
    renderWithQuery(
      <EditSetModal
        set={{ id: 55, weight: 135, reps: 5, unit: 'lb' }}
        personId={7}
        exerciseId={1}
        exerciseName="Bench Press"
        sessionId={101}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Reps');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-3' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(editSet).toHaveBeenCalledWith(55, { weight: 135, reps: 5, durationSeconds: null }),
    );
  });
});

describe('EditSetModal, cardio with a distance', () => {
  const run = { id: 55, weight: 0, reps: 0, durationSeconds: 1668, unit: 'lb' };
  const open = (set) =>
    renderWithQuery(
      <EditSetModal set={set} personId={7} exerciseId={5} sessionId={101} loadType="bodyweight" distanceStyle="pace" distanceUnit="mi" onClose={vi.fn()} onSaved={vi.fn()} />,
    );
  const type = (value) => {
    const box = screen.getByLabelText(/Distance/);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
  };
  const saved = () => editSet.mock.calls.at(-1)?.[1];

  beforeEach(() => {
    vi.clearAllMocks();
    editSet.mockResolvedValue({});
  });

  it('adds a distance to an old run', async () => {
    open(run);
    expect(screen.getByText('Leave distance empty to keep just the time')).toBeInTheDocument();
    type('3.1');
    expect(screen.getByText('8:58 /mi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved()).toMatchObject({ durationSeconds: 1668, distance: 3.1, distanceUnit: 'mi' }));
  });

  it('asks in place before saving a pace nobody goes', async () => {
    open({ ...run, durationSeconds: 60 });
    type('3.1');
    expect(screen.getByText('0:19 /mi looks too fast. Check the distance and the time.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }));
    await waitFor(() => expect(saved()).toMatchObject({ durationSeconds: 60, distance: 3.1 }));
  });

  it('takes one off by sending 0, in the unit it was logged in', async () => {
    open({ ...run, distance: 5, distanceUnit: 'km' });
    expect(screen.getByLabelText('Distance (km)')).toHaveValue('5');
    type('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved()).toMatchObject({ distance: 0, distanceUnit: 'km' }));
  });
});
