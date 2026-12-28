import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { createRoutine } from '../../api/routines';
import { useHistory } from '../../hooks/useHistory';
import DoItAgainPage from './DoItAgainPage';

const showToast = vi.fn();
const startRoutine = vi.fn();
const openDraft = vi.fn();
let mockOnline = true;
let mockCanWrite = true;
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activePersonId: 7 }) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { defaultUnit: 'lb' }, people: [{ id: 7, name: 'Alex' }] }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => mockCanWrite }) }));
vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: () => mockOnline }));
vi.mock('../../hooks/useHistory', () => ({ useHistory: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({
  useExercises: () => ({ exercises: [{ id: 1, name: 'Bench Press', primaryMuscles: ['chest'] }], loading: false }),
}));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: () => ({ routines: [] }), refreshRoutineLists: vi.fn(async () => {}) }));
vi.mock('../../api/routines', () => ({ createRoutine: vi.fn() }));
vi.mock('./useRoutineStart', () => ({ useRoutineStart: () => ({ startRoutine }) }));
vi.mock('./useOpenBuilder', () => ({ useOpenBuilder: () => ({ openDraft }) }));

const entry = (exerciseId, exerciseName) => ({ exerciseId, exerciseName, sets: [{ weight: 100, reps: 8, unit: 'lb' }] });
const workout = (entries) => ({ id: 40, startedAt: '2026-12-24T18:00:00Z', endedAt: '2026-12-24T19:00:00Z', entries });
const held = (history, extra) => useHistory.mockReturnValue({ history, held: true, loading: false, ...extra });

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const renderPage = () =>
  renderWithQuery(
    <MemoryRouter initialEntries={['/app/log/again/40']}>
      <Routes>
        <Route path="/app/log/again/:sessionId" element={<DoItAgainPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

describe('DoItAgainPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOnline = true;
    mockCanWrite = true;
    held([workout([entry(1, 'Bench Press')])]);
  });

  it('shows the workout as a routine, and saves nothing by itself', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Upper push', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('1 set')).toBeInTheDocument();
    expect(createRoutine).not.toHaveBeenCalled();
  });

  it('Start saves it as a routine, with no weights, and begins it', async () => {
    const saved = { id: 90, name: 'Upper push', exercises: [] };
    createRoutine.mockResolvedValue(saved);
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Start Upper push' }));

    await waitFor(() => expect(startRoutine).toHaveBeenCalledWith(saved));
    const [personId, request] = createRoutine.mock.calls[0];
    expect(personId).toBe(7);
    expect(request).toMatchObject({ name: 'Upper push', routineType: 'standard', exercises: [{ exerciseId: 1, targetSetCount: 1, targetWeight: null }] });
    // Back never returns here, where a second Start would save it twice.
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/90'));
  });

  it('left while it saves: says whose routine it is, begins nothing and moves nobody', async () => {
    let answer;
    createRoutine.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { unmount } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Start Upper push' }));
    await waitFor(() => expect(createRoutine).toHaveBeenCalled());

    unmount();
    answer({ id: 90, name: 'Upper push', exercises: [] });

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Saved Upper push to Alex's routines"));
    expect(startRoutine).not.toHaveBeenCalled();
  });

  it('starts nothing when the save fails', async () => {
    createRoutine.mockRejectedValue(new Error('down'));
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Start Upper push' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Couldn't save that routine. Try again.", { tone: 'error' }));
    expect(startRoutine).not.toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent('/app/log/again/40');
  });

  it('with no connection says why Start waits, and Edit still opens the builder', () => {
    mockOnline = false;
    renderPage();

    expect(screen.getByRole('button', { name: 'Start Upper push' })).toBeDisabled();
    expect(screen.getByText('Saving a routine needs a connection.', { selector: 'p' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(openDraft.mock.calls[0][0].rows.map((r) => r.exerciseId)).toEqual([1]);
  });

  it('says which exercise it had to leave out', () => {
    held([workout([entry(1, 'Bench Press'), entry(9, 'Old Curl')])]);
    renderPage();
    expect(screen.getByText("Old Curl isn't in your library any more, so not in this routine.")).toBeInTheDocument();
  });

  it('offers no Start to a login that may only look', () => {
    mockCanWrite = false;
    renderPage();
    expect(screen.queryByRole('button', { name: /^Start/ })).not.toBeInTheDocument();
  });

  it('says so when the workout is gone, or History never reached this device', () => {
    held([]);
    const { unmount } = renderPage();
    expect(screen.getByText("This workout isn't here any more")).toBeInTheDocument();
    unmount();

    held([], { held: false });
    renderPage();
    expect(screen.getByText('Your workouts need a connection the first time.')).toBeInTheDocument();
  });
});
