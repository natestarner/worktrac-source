import { act, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import PastWorkoutHeader from './PastWorkoutHeader';
import { deleteSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { hasUnsyncedWrites } from '../../lib/queryClient';

// The words leave the year off only within this year, so today is pinned.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00') }));
afterEach(() => vi.useRealTimers());

const showToast = vi.fn();
const openConfirm = vi.fn();
const doneEditingSession = vi.fn();
const clearVolumePrCelebrated = vi.fn();
const navigate = vi.fn();
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { plan: 'FREE' } }) }));
vi.mock('../../hooks/useHistoryWindow', () => ({ useHistoryWindow: () => ({ historyWindow: null }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast, openConfirm }) }));
vi.mock('../../context/AppStateContext', () => ({
  useAppState: () => ({ doneEditingSession, clearVolumePrCelebrated }),
}));
vi.mock('../../api/sessions', () => ({
  deleteSession: vi.fn(),
  editSession: vi.fn(),
  getHistory: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../lib/queryClient', async (importOriginal) => ({
  ...(await importOriginal()),
  hasUnsyncedWrites: vi.fn(() => false),
}));
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigate }));

const at = (d, h, mi = 0) => new Date(2026, 5, d, h, mi).toISOString();
const WORKOUT = { id: 5, startedAt: at(10, 18), endedAt: at(10, 19) };

function renderHeader(session = WORKOUT, props = {}) {
  return renderWithQuery(
    <MemoryRouter>
      <PastWorkoutHeader session={session} personId={7} onSaved={vi.fn()} onDone={vi.fn()} {...props} />
    </MemoryRouter>,
  );
}

const deleteButton = () => screen.queryByRole('button', { name: 'Delete workout' });

// Answers the confirm the way a tap on its red button does.
async function confirmDelete() {
  fireEvent.click(deleteButton());
  await act(async () => openConfirm.mock.calls.at(-1)[1]());
}

beforeEach(() => {
  vi.clearAllMocks();
  hasUnsyncedWrites.mockReturnValue(false);
});

describe('PastWorkoutHeader', () => {
  it('names the day and when it was', () => {
    renderHeader();
    expect(screen.getByRole('heading', { name: 'Editing Wed, Jun 10' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change date and time: 6:00–7:00 PM' })).toBeInTheDocument();
  });

  // "Editing today" read as today's own workout.
  it('names the date even for today', () => {
    const now = new Date();
    renderHeader({ id: 5, startedAt: now.toISOString(), endedAt: now.toISOString() });
    const day = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    expect(screen.getByRole('heading', { name: new RegExp(`^Editing ${day}, \\d+:\\d\\d [AP]M$`) })).toBeInTheDocument();
    expect(screen.getByText('Past workout')).toBeInTheDocument();
  });

  it('is only the day and Done with an exercise open', () => {
    renderHeader(WORKOUT, { slim: true });
    expect(screen.getByRole('heading', { name: 'Editing Wed, Jun 10' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Done' })]);
  });

  it('says so when there is no end time', () => {
    renderHeader({ ...WORKOUT, endedAt: WORKOUT.startedAt });
    expect(screen.getByText('6:00 PM · no end time')).toBeInTheDocument();
  });

  it('opens the date and time sheet', () => {
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: /^Change date and time/ }));
    expect(screen.getByRole('dialog', { name: 'Date and time' })).toBeInTheDocument();
  });

  it('offers no delete for a workout still going', () => {
    renderHeader({ ...WORKOUT, endedAt: null });
    expect(deleteButton()).not.toBeInTheDocument();
  });

  it('asks first, then deletes, closes the editor and goes to History', async () => {
    deleteSession.mockResolvedValue(undefined);
    const { queryClient } = renderHeader();
    queryClient.setQueryData(queryKeys.history(7), [{ ...WORKOUT, entries: [{ exerciseId: 42, sets: [] }] }]);

    fireEvent.click(deleteButton());
    expect(openConfirm.mock.calls[0][2]).toEqual({ title: 'Delete this workout?', confirmLabel: 'Delete' });
    expect(deleteSession).not.toHaveBeenCalled();

    await act(async () => openConfirm.mock.calls[0][1]());
    expect(deleteSession).toHaveBeenCalledWith(5);
    expect(clearVolumePrCelebrated).toHaveBeenCalledWith(42);
    expect(doneEditingSession).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/app/history');
    expect(showToast).toHaveBeenCalledWith('Workout deleted');
  });

  it('treats one already gone as deleted', async () => {
    deleteSession.mockRejectedValue(Object.assign(new Error('Session not found'), { status: 404 }));
    renderHeader();
    await confirmDelete();
    expect(showToast).toHaveBeenCalledWith('Workout deleted');
  });

  it('stays in the editor when the delete fails', async () => {
    deleteSession.mockRejectedValue(new Error('Failed to fetch'));
    renderHeader();
    await confirmDelete();
    expect(doneEditingSession).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Couldn't delete that workout. Try again.", { tone: 'error' });
  });

  // A set still queued for this workout would arrive after it was gone.
  it('waits for sets that are still saving', async () => {
    hasUnsyncedWrites.mockReturnValue(true);
    renderHeader();
    await confirmDelete();
    expect(deleteSession).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Some changes are still saving. Try again in a moment.', { tone: 'info' });
  });
});
