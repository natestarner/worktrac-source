import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import RoutineUpdateLine from './RoutineUpdate';
import { dismissRoutineUpdate, getRoutineUpdate, takeRoutineUpdate } from '../../api/shared';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { refreshRoutineLists } from '../../hooks/useRoutines';

vi.mock('../../api/shared', () => ({ getRoutineUpdate: vi.fn(), takeRoutineUpdate: vi.fn(), dismissRoutineUpdate: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Ana', isPrimary: false }] }) }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: vi.fn() }));
vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }));
vi.mock('../../hooks/useRoutines', () => ({ refreshRoutineLists: vi.fn(async () => {}) }));

const COPY = { id: 5, name: 'Morning Burn', sourceName: 'Tom', updateAvailable: true };
const UPDATE = {
  version: 4,
  name: 'Morning Burn',
  sourceName: 'Tom',
  edited: false,
  routine: [{ field: 'rounds', from: '3', to: '4' }],
  steps: [
    { kind: 'added', exerciseName: 'Plank', imageKey: 'plank', position: 2, details: [{ field: 'time', from: null, to: '45' }] },
    { kind: 'removed', exerciseName: 'Burpee', imageKey: null, position: null, details: [] },
  ],
};

let showToast;

async function openSheet(routine = COPY) {
  renderWithQuery(<RoutineUpdateLine routine={routine} personId={7} />);
  fireEvent.click(screen.getByRole('button', { name: 'Tom updated Morning Burn. See what changed' }));
}
const updateButton = () => screen.findByRole('button', { name: 'Update my copy' });

describe('RoutineUpdateLine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    showToast = vi.fn();
    useUI.mockReturnValue({ showToast });
    useAppState.mockReturnValue({ activeRoutinesByPerson: {} });
    useTimedPlay.mockReturnValue({ run: null });
    useAccountAccess.mockReturnValue({ canWritePerson: () => true, readOnlyMessage: () => 'Not yours' });
    useOnlineStatus.mockReturnValue(true);
    getRoutineUpdate.mockResolvedValue(UPDATE);
    takeRoutineUpdate.mockResolvedValue({});
    dismissRoutineUpdate.mockResolvedValue(undefined);
  });

  it('is nothing when there is no update, or on a list from before there were any', () => {
    renderWithQuery(<RoutineUpdateLine routine={{ ...COPY, updateAvailable: false }} personId={7} />);
    renderWithQuery(<RoutineUpdateLine routine={{ id: 6, name: 'Old', sourceName: 'Tom' }} personId={7} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(getRoutineUpdate).not.toHaveBeenCalled();
  });

  it('lists what changed, and Update takes the version that was shown', async () => {
    await openSheet();
    expect(await screen.findByRole('region', { name: 'Added' })).toHaveTextContent('Plank0:45');
    expect(screen.getByRole('region', { name: 'Changed' })).toHaveTextContent('Rounds3 → 4');
    expect(screen.getByRole('region', { name: 'Removed' })).toHaveTextContent('Burpee');
    expect(screen.queryByText(/You’ve changed this copy/)).toBeNull();
    fireEvent.click(await updateButton());
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Updated to Tom’s latest. Your weights stayed.'));
    expect(takeRoutineUpdate).toHaveBeenCalledWith(7, 5, 4);
    expect(refreshRoutineLists).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Keep mine changes nothing and hides it until the next one', async () => {
    await openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep mine' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Kept yours. You'll see it again if Tom changes it."));
    expect(dismissRoutineUpdate).toHaveBeenCalledWith(7, 5, 4);
    expect(takeRoutineUpdate).not.toHaveBeenCalled();
  });

  it('warns first when the copy has been changed', async () => {
    getRoutineUpdate.mockResolvedValue({ ...UPDATE, edited: true });
    await openSheet();
    expect(await screen.findByText(/You’ve changed this copy/)).toBeInTheDocument();
  });

  it('waits while the routine is being played here, by anyone', async () => {
    useAppState.mockReturnValue({ activeRoutinesByPerson: { 8: { routineId: 5, routineName: 'Push Day', startedAt: new Date().toISOString(), logged: true } } });
    await openSheet();
    expect(await updateButton()).toBeDisabled();
    expect(screen.getByText('Ana is doing Push Day now. You can update it once Ana has finished.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep mine' })).toBeEnabled();
  });

  it('shows the new list, and takes nothing, when the original changed again meanwhile', async () => {
    takeRoutineUpdate.mockRejectedValue(Object.assign(new Error('changed'), { status: 409 }));
    await openSheet();
    await updateButton();
    getRoutineUpdate.mockResolvedValue({ ...UPDATE, version: 5, routine: [], steps: [UPDATE.steps[0]] });
    fireEvent.click(await updateButton());
    expect(await screen.findByText('Tom has just changed it again. This is the latest.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Removed' })).toBeNull();
    // The button shows its spinner a beat longer than the answer took (Button's MIN_PENDING_MS).
    await waitFor(async () => expect(await updateButton()).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(await updateButton());
    await waitFor(() => expect(takeRoutineUpdate).toHaveBeenLastCalledWith(7, 5, 5));
  });

  it('says so in the sheet when it fails', async () => {
    takeRoutineUpdate.mockRejectedValue(Object.assign(new Error('boom'), { status: 503 }));
    await openSheet();
    fireEvent.click(await updateButton());
    expect(await screen.findByText("That didn't go through. Try again.")).toBeInTheDocument();
  });

  it('says the original is no longer shared', async () => {
    getRoutineUpdate.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));
    await openSheet();
    expect(await screen.findByText(/Tom isn't sharing this routine anymore/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update my copy' })).toBeNull();
  });

  it('offline, the list held here shows with both answers off', async () => {
    useOnlineStatus.mockReturnValue(false);
    await openSheet();
    expect(await updateButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Keep mine' })).toBeDisabled();
  });

  it('a copy that already matches just closes the matter', async () => {
    getRoutineUpdate.mockResolvedValue({ ...UPDATE, routine: [], steps: [] });
    await openSheet();
    expect(await screen.findByText('Your copy already matches it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(dismissRoutineUpdate).toHaveBeenCalledWith(7, 5, 4));
  });
});
