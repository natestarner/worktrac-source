import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConfigureExerciseModal from './ConfigureExerciseModal';
import { setPersistentNote } from '../../api/notes';
import { setExercisePlates, setExerciseTags, updateExercise, updateExerciseLoadType, updateExerciseMuscles, updateExercisePicture } from '../../api/exercises';

// "Measured in" in Customize: Weight & reps <-> Bodyweight for the household's own REP exercises,
// saved on tap (an online-only edit), never offered for a library exercise or a timed one (an
// exercise's measure is fixed once sets exist).
describe('ConfigureExerciseModal load type', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ showToast: vi.fn() });
  });
  afterEach(() => onlineManager.setOnline(true));

  function renderWith(exercise, { loadType = 'external', accountAccess = { isMember: false, ownerName: null } } = {}) {
    access.current = accountAccess;
    const onLoadTypeSaved = vi.fn();
    render(
      <ConfigureExerciseModal
        exercise={exercise}
        personId={1}
        exerciseId={exercise.id}
        allTags={[]}
        appliedTagNames={[]}
        customFields={[]}
        onClose={vi.fn()}
        onFieldsChanged={vi.fn()}
        onTagsChanged={vi.fn()}
        onExerciseChanged={vi.fn()}
        onRequestDelete={vi.fn()}
        loadType={loadType}
        onLoadTypeSaved={onLoadTypeSaved}
      />,
    );
    return onLoadTypeSaved;
  }

  const MY_DIP = { id: 9, name: 'Ring Dip', trackingType: 'strength', isGlobal: false, createdByYou: true, renamable: true };

  it('switches a rep exercise to Bodyweight and hands back the saved row', async () => {
    const updated = { id: 9, loadType: 'bodyweight' };
    updateExerciseLoadType.mockResolvedValue(updated);
    const onLoadTypeSaved = renderWith(MY_DIP);

    expect(screen.getByRole('button', { name: 'Weight & reps' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Time' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bodyweight' }));

    await waitFor(() => expect(updateExerciseLoadType).toHaveBeenCalledWith(9, 'bodyweight'));
    await waitFor(() => expect(onLoadTypeSaved).toHaveBeenCalledWith(updated));
    expect(screen.getByRole('button', { name: 'Bodyweight' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('goes back to what was saved when the save fails', async () => {
    updateExerciseLoadType.mockRejectedValue(new Error('nope'));
    renderWith(MY_DIP, { loadType: 'bodyweight' });

    fireEvent.click(screen.getByRole('button', { name: 'Weight & reps' }));
    await waitFor(() => expect(updateExerciseLoadType).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bodyweight' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('is not offered for a library exercise or a timed one', () => {
    renderWith({ id: 1, name: 'Pull-up', trackingType: 'strength', isGlobal: true });
    expect(screen.queryByRole('button', { name: 'Bodyweight' })).toBeNull();
  });

  it('is not offered for a timed exercise of your own', () => {
    renderWith({ ...MY_DIP, trackingType: 'duration' });
    expect(screen.queryByRole('button', { name: 'Bodyweight' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Weight & reps' })).toBeNull();
  });
});

// The picture of one of the household's own exercises: an online-only edit saved on choosing, handing
// the server's row back so the caller can update the cached catalog.
describe('ConfigureExerciseModal picture', () => {
  const showToast = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ showToast });
  });
  afterEach(() => onlineManager.setOnline(true));

  const MINE = { id: 9, name: 'Strict Squat', trackingType: 'strength', isGlobal: false, createdByYou: true, renamable: true };
  function renderWith(exercise, accountAccess = { isMember: false, ownerName: null }) {
    access.current = accountAccess;
    const onPictureSaved = vi.fn();
    render(
      <ConfigureExerciseModal
        exercise={exercise}
        personId={1}
        exerciseId={exercise.id}
        customFields={[]}
        onClose={vi.fn()}
        onFieldsChanged={vi.fn()}
        onTagsChanged={vi.fn()}
        imageKey="air-squat"
        onPictureSaved={onPictureSaved}
      />,
    );
    return onPictureSaved;
  }
  const row = () => screen.getByRole('button', { name: 'Picture' });

  it('saves the picture chosen and hands back the saved row', async () => {
    const updated = { id: 9, imageKey: 'barbell-back-squat' };
    updateExercisePicture.mockResolvedValue(updated);
    const onPictureSaved = renderWith(MINE);
    expect(row()).toHaveAccessibleDescription('Air Squat');

    fireEvent.click(row());
    fireEvent.click(screen.getAllByRole('button', { name: 'Barbell Back Squat' })[0]);

    expect(row()).toHaveAccessibleDescription('Barbell Back Squat');
    // Still focusable while its own save runs, so Escape keeps working.
    expect(row()).toHaveFocus();
    await waitFor(() => expect(updateExercisePicture).toHaveBeenCalledWith(9, 'barbell-back-squat'));
    await waitFor(() => expect(onPictureSaved).toHaveBeenCalledWith(updated));
  });

  it('goes back to the saved picture, and says so, when the save fails', async () => {
    updateExercisePicture.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    renderWith(MINE);
    fireEvent.click(row());
    fireEvent.click(screen.getByRole('button', { name: 'Kettlebell' }));
    await waitFor(() => expect(row()).toHaveAccessibleDescription('Air Squat'));
    expect(showToast).toHaveBeenCalledWith("Your picture didn't save. Try again.", { tone: 'error' });
  });

  it('does not open offline', () => {
    onlineManager.setOnline(false);
    renderWith(MINE);
    expect(row()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(row());
    expect(screen.queryByRole('heading', { name: 'Choose a picture' })).toBeNull();
  });

  it("is not offered on a library exercise, or to a member on somebody else's", () => {
    renderWith({ id: 1, name: 'Hammer Curl', isGlobal: true });
    expect(screen.queryByRole('button', { name: 'Picture' })).toBeNull();
    cleanup();
    renderWith({ ...MINE, createdByYou: false, createdByName: 'Nate' }, { isMember: true, ownerName: 'Nate' });
    expect(screen.queryByRole('button', { name: 'Picture' })).toBeNull();
  });
});

// Muscles worked on the household's own exercises: an online-only edit, offered to whoever may
// change them, handing the server's row back so the caller can update the cached catalog.
describe('ConfigureExerciseModal muscles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ showToast: vi.fn() });
  });
  afterEach(() => onlineManager.setOnline(true));

  function renderWithMuscles(exercise, accountAccess, onMusclesSaved = vi.fn(), onClose = vi.fn()) {
    access.current = accountAccess;
    render(
      <ConfigureExerciseModal
        exercise={exercise}
        personId={1}
        exerciseId={exercise.id}
        allTags={[]}
        appliedTagNames={[]}
        customFields={[]}
        onClose={onClose}
        onFieldsChanged={vi.fn()}
        onTagsChanged={vi.fn()}
        onExerciseChanged={vi.fn()}
        onRequestDelete={vi.fn()}
        muscles={{ primary: ['biceps'], secondary: [] }}
        onMusclesSaved={onMusclesSaved}
      />,
    );
    return onMusclesSaved;
  }

  it('lets the creator change them, and hands back the saved row', async () => {
    const updated = { id: 9, primaryMuscles: ['biceps'], secondaryMuscles: ['forearms'] };
    updateExerciseMuscles.mockResolvedValue(updated);
    const onMusclesSaved = renderWithMuscles(
      { id: 9, name: 'My Curl', isGlobal: false, createdByYou: true, renamable: true },
      { isMember: true, ownerName: 'Nate' },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Chest and arms' }));
    expect(screen.getByRole('button', { name: 'Biceps: primary' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Forearms: not worked' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forearms: primary' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update muscles' }));

    await waitFor(() => expect(updateExerciseMuscles).toHaveBeenCalledWith(9, { primary: ['biceps'], secondary: ['forearms'] }));
    await waitFor(() => expect(onMusclesSaved).toHaveBeenCalledWith(updated));
  });

  // Picking muscles and then closing reads as done -- nobody should have to find "Update muscles"
  // first. Both exits, and Escape, which Modal routes through the same onClose as the X.
  const MY_CURL = { id: 9, name: 'My Curl', isGlobal: false, createdByYou: true, renamable: true };
  const CREATOR = { isMember: true, ownerName: 'Nate' };

  function addForearms() {
    fireEvent.click(screen.getByRole('button', { name: 'Chest and arms' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forearms: not worked' }));
  }

  it.each([
    ['Done', () => fireEvent.click(screen.getByRole('button', { name: 'Done' }))],
    ['the X', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' })],
  ])('saves an un-updated muscle edit when closed with %s', async (_label, close) => {
    const updated = { id: 9, primaryMuscles: ['biceps', 'forearms'], secondaryMuscles: [] };
    updateExerciseMuscles.mockResolvedValue(updated);
    const onClose = vi.fn();
    const onMusclesSaved = renderWithMuscles(MY_CURL, CREATOR, vi.fn(), onClose);

    addForearms();
    close();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(updateExerciseMuscles).toHaveBeenCalledWith(9, { primary: ['biceps', 'forearms'], secondary: [] });
    await waitFor(() => expect(onMusclesSaved).toHaveBeenCalledWith(updated));
  });

  it('closes without a write when nothing changed', () => {
    const onClose = vi.fn();
    renderWithMuscles(MY_CURL, CREATOR, vi.fn(), onClose);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(updateExerciseMuscles).not.toHaveBeenCalled();
  });

  it('does not save twice after "Update muscles" already did', async () => {
    updateExerciseMuscles.mockResolvedValue({ id: 9, primaryMuscles: ['biceps', 'forearms'], secondaryMuscles: [] });
    const onClose = vi.fn();
    renderWithMuscles(MY_CURL, CREATOR, vi.fn(), onClose);

    addForearms();
    fireEvent.click(screen.getByRole('button', { name: 'Update muscles' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Update muscles' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(updateExerciseMuscles).toHaveBeenCalledTimes(1);
  });

  // Closing never waits on the server, so a failed save must still be said out loud -- the modal
  // closing as if it saved would be the silently-lost outcome.
  it('closes anyway and says so when the save fails', async () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ showToast });
    updateExerciseMuscles.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    const onClose = vi.fn();
    renderWithMuscles(MY_CURL, CREATOR, vi.fn(), onClose);

    addForearms();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith("Your muscle changes didn't save. Try again.", { tone: 'error' }),
    );
  });

  // Signal dropped between picking and closing: the gate's own connection message, then it closes.
  it('closes and says it needs a connection when signal dropped after the edit', () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ showToast });
    const onClose = vi.fn();
    renderWithMuscles(MY_CURL, CREATOR, vi.fn(), onClose);

    addForearms();
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(updateExerciseMuscles).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Editing needs a connection.', { tone: 'info' });
  });

  it('is not offered on a library exercise', () => {
    renderWithMuscles({ id: 1, name: 'Hammer Curl', isGlobal: true }, { isMember: false, ownerName: null });
    expect(screen.queryByRole('group', { name: 'Muscles worked' })).toBeNull();
  });

  it("is not offered to a member on somebody else's exercise", () => {
    renderWithMuscles(
      { id: 3, name: "Nate's Curl", isGlobal: false, createdByYou: false, createdByName: 'Nate', renamable: false },
      { isMember: true, ownerName: 'Nate' },
    );
    expect(screen.queryByRole('group', { name: 'Muscles worked' })).toBeNull();
  });
});
import { useUI } from '../../context/UIContext';

vi.mock('../../api/exercises', () => ({
  addCustomField: vi.fn(),
  updateCustomField: vi.fn(),
  removeCustomField: vi.fn(),
  setExercisePlates: vi.fn(),
  setExerciseTags: vi.fn(),
  updateExercise: vi.fn(),
  updateExerciseMuscles: vi.fn(),
  updateExerciseLoadType: vi.fn(),
  updateExercisePicture: vi.fn(),
}));

vi.mock('../../hooks/useExercises', () => ({
  useExercises: () => ({
    exercises: [
      { id: 101, name: 'Air Squat', isGlobal: true, imageKey: 'air-squat' },
      { id: 102, name: 'Barbell Back Squat', isGlobal: true, imageKey: 'barbell-back-squat' },
    ],
  }),
}));

vi.mock('../../api/notes', () => ({
  setPersistentNote: vi.fn(),
}));

vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));

const auth = vi.hoisted(() => ({ current: { account: { defaultUnit: 'lb' } } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth.current }));

vi.mock('../../api/account', () => ({ setHouseholdPlates: vi.fn() }));

const access = vi.hoisted(() => ({ current: {} }));
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => access.current,
}));

const asOwner = { isMember: false, ownerName: null };
const asMember = { isMember: true, ownerName: 'Nate' };

function renderModal(exercise, accountAccess = asOwner, { onClose = vi.fn(), allTags = [], appliedTagNames = [], onTagsChanged = vi.fn() } = {}) {
  access.current = accountAccess;
  return render(
    <ConfigureExerciseModal
      exercise={exercise}
      personId={1}
      exerciseId={exercise.id}
      allTags={allTags}
      appliedTagNames={appliedTagNames}
      customFields={[]}
      onClose={onClose}
      onFieldsChanged={vi.fn()}
      onTagsChanged={onTagsChanged}
      onExerciseChanged={vi.fn()}
      onRequestDelete={vi.fn()}
    />,
  );
}

describe('ConfigureExerciseModal ownership', () => {
  beforeEach(() => {
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ showToast: vi.fn() });
    access.current = asOwner;
  });
  afterEach(() => onlineManager.setOnline(true));

  it('shows "Created by you" plus rename + delete for your own exercise', () => {
    renderModal({ id: 1, name: 'My Curl', isGlobal: false, createdByYou: true, renamable: true });

    expect(screen.getByText('Created by you')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete this exercise' })).toBeInTheDocument();
  });

  it('shows "Preloaded exercise" and no rename/delete for a shared exercise', () => {
    renderModal({ id: 2, name: 'Barbell Bench Press', isGlobal: true });

    expect(screen.getByText('Preloaded exercise')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete this exercise' })).not.toBeInTheDocument();
  });

  // The reported bug, both halves in one test: an owner opening a MEMBER's exercise used to be
  // told they created it, because `isGlobal` was standing in for authorship.
  it('names the real creator for an owner looking at a member’s exercise, and still lets them rename it', () => {
    renderModal({ id: 3, name: 'Yoke Carry', isGlobal: false, createdByYou: false, createdByName: 'Sam', renamable: true });

    expect(screen.getByText('Created by Sam')).toBeInTheDocument();
    expect(screen.queryByText('Created by you')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete this exercise' })).toBeInTheDocument();
  });

  it('gives a member the name as plain text, and says who to ask, on somebody else’s exercise', () => {
    renderModal(
      { id: 4, name: 'Yoke Carry', isGlobal: false, createdByYou: false, createdByName: 'Nate', renamable: false },
      asMember,
    );

    expect(screen.getByText('Created by Nate')).toBeInTheDocument();
    expect(screen.getByText('Only Nate or the account owner can rename this exercise.')).toBeInTheDocument();
    // The control is gone, not merely disabled -- and the name is still readable.
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Yoke Carry')).not.toBeInTheDocument();
    expect(screen.getByText('Yoke Carry')).toBeInTheDocument();
  });

  it('tells a member whose own exercise is now in use to ask the owner, and offers the alternative', () => {
    renderModal(
      { id: 5, name: 'Sled Push', isGlobal: false, createdByYou: true, createdByName: 'Sam', renamable: false },
      asMember,
    );

    expect(screen.getByText('Created by you')).toBeInTheDocument();
    expect(
      screen.getByText(/Other people have already logged this, so only Nate can rename it now/),
    ).toBeInTheDocument();
    expect(screen.getByText(/add your own exercise instead/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  // Delete is DELETE_SHARED_RESOURCE, which no member holds -- so it 403'd for every member on
  // every exercise, including ones they created.
  it('never offers Delete to a member, even on an exercise they created', () => {
    renderModal(
      { id: 6, name: 'Sled Push', isGlobal: false, createdByYou: true, renamable: true },
      asMember,
    );

    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete this exercise' })).not.toBeInTheDocument();
  });

  it('names nobody when the creator is unknown, rather than claiming "you"', () => {
    renderModal(
      { id: 7, name: 'Old Row', isGlobal: false, createdByYou: false, createdByName: null, renamable: false },
      asMember,
    );

    expect(screen.getByText('Household exercise')).toBeInTheDocument();
    expect(screen.queryByText('Created by you')).not.toBeInTheDocument();
    expect(
      screen.getByText('Only the person who added it or the account owner can rename this exercise.'),
    ).toBeInTheDocument();
  });

  // ⚠️ resilience.md axis D: a PersonExerciseDto cached before these fields existed has NEITHER of
  // them. It must degrade to the pre-change behaviour -- offer the control and let the server
  // refuse -- never to locking somebody out of renaming their own exercise. Test the UPGRADE path,
  // not just a fresh row.
  it('falls open on a row cached before these fields existed', () => {
    renderModal({ id: 8, name: 'My Curl', isGlobal: false }, asMember);

    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('My Curl')).toBeInTheDocument();
    expect(screen.queryByText('Created by you')).not.toBeInTheDocument();
    expect(screen.getByText('Household exercise')).toBeInTheDocument();
  });
});

describe('ConfigureExerciseModal standing note', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ showToast: vi.fn() });
    access.current = asOwner;
  });
  afterEach(() => onlineManager.setOnline(true));

  // Regression: Modal's default autofocuses the first real control, which for a preloaded
  // exercise (no Name field) IS the standing note textarea -- popping the mobile keyboard the
  // instant the modal opens, before anyone's seen what's in it. See Modal.jsx's initialFocus doc.
  it('does not autofocus the standing note textarea on open', () => {
    renderModal({ id: 2, name: 'Barbell Bench Press', isGlobal: true, note: '' });

    expect(document.activeElement).not.toBe(screen.getByPlaceholderText('e.g. Keep elbows tucked, bad knee, go light'));
  });

  it('does not autofocus the name field on open, for the same reason', () => {
    renderModal({ id: 1, name: 'My Curl', isGlobal: false, note: '' });

    expect(document.activeElement).not.toBe(screen.getByDisplayValue('My Curl'));
  });

  it('prefills the existing standing note, even for a preloaded (global) exercise', () => {
    renderModal({ id: 2, name: 'Barbell Bench Press', isGlobal: true, note: 'Bar is loaded to 45lb' });

    expect(screen.getByPlaceholderText('e.g. Keep elbows tucked, bad knee, go light')).toHaveValue('Bar is loaded to 45lb');
  });

  const NOTE = 'e.g. Keep elbows tucked, bad knee, go light';
  const MY_CURL = { id: 1, name: 'My Curl', isGlobal: false, createdByYou: true, renamable: true, note: '' };

  // Saved when the dialog closes, by any of its three exits, and only then does it close. It used
  // to save on blur, which locked every control while the save ran (1.5 test pass: the first tap
  // on a tag after typing a note did nothing).
  it.each([
    ['Done', () => fireEvent.click(screen.getByRole('button', { name: 'Done' }))],
    ['the X', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' })],
  ])('saves the standing note when closed with %s, then closes', async (_label, close) => {
    setPersistentNote.mockResolvedValue({ note: 'Keep elbows tucked' });
    const onClose = vi.fn();
    renderModal(MY_CURL, asOwner, { onClose });

    const textarea = screen.getByPlaceholderText(NOTE);
    fireEvent.change(textarea, { target: { value: 'Keep elbows tucked' } });
    fireEvent.blur(textarea);
    expect(setPersistentNote).not.toHaveBeenCalled();

    close();

    expect(setPersistentNote).toHaveBeenCalledWith(1, 1, 'Keep elbows tucked');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('saves a new name when closed, too', async () => {
    updateExercise.mockResolvedValue({});
    const onClose = vi.fn();
    renderModal(MY_CURL, asOwner, { onClose });

    fireEvent.change(screen.getByRole('textbox', { name: 'Exercise name' }), { target: { value: 'Cable Curl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(updateExercise).toHaveBeenCalledWith(1, { name: 'Cable Curl' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('closes at once, with no write, when nothing was typed', () => {
    const onClose = vi.fn();
    renderModal({ ...MY_CURL, note: 'Already saved' }, asOwner, { onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(setPersistentNote).not.toHaveBeenCalled();
    expect(updateExercise).not.toHaveBeenCalled();
  });

  it('takes a tap on a tag straight after typing a note', async () => {
    setExerciseTags.mockResolvedValue([]);
    renderModal(MY_CURL, asOwner, { allTags: [{ id: 7, name: 'Test Cat 2' }] });

    const textarea = screen.getByPlaceholderText(NOTE);
    fireEvent.change(textarea, { target: { value: 'QA note' } });
    fireEvent.blur(textarea);
    fireEvent.click(screen.getByRole('button', { name: 'Test Cat 2' }));

    await waitFor(() => expect(setExerciseTags).toHaveBeenCalledWith(1, 1, ['Test Cat 2']));
  });

  // Typed text must never be lost to a failed save: the dialog stays open with it, says so, and
  // offers the choice. The gated write's own toast says why.
  it('stays open with the text when the save fails, and offers to discard', async () => {
    setPersistentNote.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    const onClose = vi.fn();
    renderModal(MY_CURL, asOwner, { onClose });

    fireEvent.change(screen.getByPlaceholderText(NOTE), { target: { value: 'Keep elbows tucked' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Your changes haven’t saved.');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText(NOTE)).toHaveValue('Keep elbows tucked');

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open the same way when signal dropped after typing', async () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ showToast });
    const onClose = vi.fn();
    renderModal(MY_CURL, asOwner, { onClose });

    fireEvent.change(screen.getByPlaceholderText(NOTE), { target: { value: 'Keep elbows tucked' } });
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(setPersistentNote).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Editing needs a connection.', { tone: 'info' });
  });
});

describe('ConfigureExerciseModal offline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ showToast: vi.fn() });
    // Must be an OWNER: these assert the Delete button is disabled, and it is hidden outright for
    // a member. They also happen to carry no createdByYou/renamable at all, which is the axis-D
    // fail-open path -- the Name input still renders, exactly as it did before those fields existed.
    access.current = asOwner;
  });
  afterEach(() => onlineManager.setOnline(true));

  it('still opens and shows the current name/note/tags/fields while offline', () => {
    onlineManager.setOnline(false);
    renderModal({ id: 1, name: 'My Curl', isGlobal: false, note: 'Go light' });

    expect(screen.getByDisplayValue('My Curl')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('e.g. Keep elbows tucked, bad knee, go light')).toHaveValue('Go light');
  });

  it('disables every edit control and shows an offline note while offline', () => {
    onlineManager.setOnline(false);
    renderModal({ id: 1, name: 'My Curl', isGlobal: false, note: 'Go light' });

    expect(screen.getByText(/Editing needs a connection/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('My Curl')).toBeDisabled();
    expect(screen.getByPlaceholderText('e.g. Keep elbows tucked, bad knee, go light')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete this exercise' })).toBeDisabled();
  });

  it('re-enables every control once back online', () => {
    onlineManager.setOnline(false);
    const { rerender } = renderModal({ id: 1, name: 'My Curl', isGlobal: false, note: '' });
    onlineManager.setOnline(true);
    rerender(
      <ConfigureExerciseModal
        exercise={{ id: 1, name: 'My Curl', isGlobal: false, note: '' }}
        personId={1}
        exerciseId={1}
        allTags={[]}
        appliedTagNames={[]}
        customFields={[]}
        onClose={vi.fn()}
        onFieldsChanged={vi.fn()}
        onTagsChanged={vi.fn()}
        onExerciseChanged={vi.fn()}
        onRequestDelete={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Editing needs a connection/)).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('My Curl')).not.toBeDisabled();
  });
});

// Duet, 2026-12-18 (F13): a 51st tag said "That didn't save. Try again.", never worked on retry, and
// cleared what was typed. ExerciseTagsRequest allows 50.
describe('ConfigureExerciseModal tag limit', () => {
  const MY_CURL = { id: 1, name: 'My Curl', isGlobal: false, createdByYou: true, renamable: true, note: '' };
  // Two Adds in the dialog (tags, setup fields): this is the one beside the tag field.
  const addTagButton = () => within(screen.getByPlaceholderText('New tag').parentElement).getByRole('button', { name: 'Add' });
  const FIFTY = Array.from({ length: 50 }, (_, i) => `Tag ${i + 1}`);

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useUI.mockReturnValue({ showToast: vi.fn() });
    setExerciseTags.mockResolvedValue([]);
  });

  it('says the limit and keeps the typed tag at 50, sending nothing', () => {
    renderModal(MY_CURL, asOwner, { appliedTagNames: FIFTY });

    fireEvent.change(screen.getByPlaceholderText('New tag'), { target: { value: 'One more' } });
    fireEvent.click(addTagButton());

    expect(screen.getByRole('status')).toHaveTextContent('Up to 50 tags on one exercise.');
    expect(screen.getByPlaceholderText('New tag')).toHaveValue('One more');
    expect(setExerciseTags).not.toHaveBeenCalled();
  });

  it('still takes a tag OFF at 50', async () => {
    renderModal(MY_CURL, asOwner, { appliedTagNames: FIFTY, allTags: [{ id: 1, name: 'Tag 1' }] });

    fireEvent.click(screen.getByRole('button', { name: 'Tag 1' }));

    await waitFor(() => expect(setExerciseTags).toHaveBeenCalledWith(1, 1, FIFTY.slice(1)));
  });

  it('keeps the typed tag when the save fails, and clears it once one lands', async () => {
    setExerciseTags.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }));
    renderModal(MY_CURL, asOwner);
    const field = screen.getByPlaceholderText('New tag');

    fireEvent.change(field, { target: { value: 'Legs' } });
    fireEvent.click(addTagButton());
    await waitFor(() => expect(setExerciseTags).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(addTagButton()).not.toHaveAttribute('aria-busy', 'true'));
    expect(field).toHaveValue('Legs');

    fireEvent.click(addTagButton());
    await waitFor(() => expect(field).toHaveValue(''));
  });
});

describe('ConfigureExerciseModal name refusal', () => {
  it('says it under the name, where it can be read, and clears it on the next change', async () => {
    const showToast = vi.fn();
    useUI.mockReturnValue({ showToast });
    updateExercise.mockRejectedValue(Object.assign(new Error('You already have an exercise called Squat.'), { status: 409 }));
    renderModal({ id: 1, name: 'My Curl', isGlobal: false, createdByYou: true, renamable: true });
    const field = screen.getByLabelText('Exercise name');
    fireEvent.change(field, { target: { value: 'Squat' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('You already have an exercise called Squat.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(showToast).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'Squat 2' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('ConfigureExerciseModal plates', () => {
  const BENCH = { id: 3, name: 'Barbell Bench Press', trackingType: 'strength', isGlobal: true };
  const plates = () => screen.queryByRole('switch', { name: 'Show plates in How-to' });

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ showToast: vi.fn() });
    setExercisePlates.mockResolvedValue({});
  });

  it('is on for a bar and off for a machine, and not there for a dumbbell', () => {
    renderModal(BENCH, { ...asOwner, isOwner: true });
    expect(plates()).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Your bar (lb)' })).toHaveValue('45');
    expect(screen.getByRole('button', { name: /Household.s plates/ })).toBeInTheDocument();
    cleanup();
    renderModal({ ...BENCH, name: 'Leg Press' }, asOwner);
    expect(plates()).not.toBeChecked();
    expect(screen.queryByRole('textbox', { name: /Empty machine/ })).toBeNull();
    cleanup();
    renderModal({ ...BENCH, name: 'Dumbbell Bench Press' }, asOwner);
    expect(plates()).toBeNull();
  });

  it('saves the switch on tap, and an answer that is the usual one as none', async () => {
    renderModal({ ...BENCH, name: 'Leg Press' }, asOwner);
    fireEvent.click(plates());
    await waitFor(() => expect(setExercisePlates).toHaveBeenLastCalledWith(1, 3, { showPlates: true, barWeight: null, barUnit: null }));
    expect(screen.getByRole('textbox', { name: 'Empty machine (lb)' })).toHaveValue('0');
    fireEvent.click(plates());
    await waitFor(() => expect(setExercisePlates).toHaveBeenLastCalledWith(1, 3, { showPlates: null, barWeight: null, barUnit: null }));
  });

  it('puts the switch back when the save fails', async () => {
    setExercisePlates.mockRejectedValue(new Error('nope'));
    renderModal(BENCH, asOwner);
    fireEvent.click(plates());
    await waitFor(() => expect(plates()).toBeChecked());
    expect(setExercisePlates).toHaveBeenCalledTimes(1);
  });

  it('saves the bar on closing, and stays open if that fails', async () => {
    setExercisePlates.mockRejectedValueOnce(new Error('nope'));
    const onClose = vi.fn();
    renderModal(BENCH, asOwner, { onClose });
    const bar = screen.getByRole('textbox', { name: 'Your bar (lb)' });
    fireEvent.focus(bar);
    fireEvent.change(bar, { target: { value: '15' } });
    fireEvent.blur(bar);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText(/Your changes haven.t saved/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(setExercisePlates).toHaveBeenLastCalledWith(1, 3, { showPlates: null, barWeight: 15, barUnit: 'lb' });
  });
});
