import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { listPrograms } from '../../api/programs';
import { listRoutines, removeRoutine } from '../../api/routines';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { usePrograms } from '../../hooks/usePrograms';
import { renderWithQuery } from '../../test/queryWrapper';
import { useDeleteRoutine } from './useDeleteRoutine';

vi.mock('../../api/programs', () => ({ listPrograms: vi.fn() }));
vi.mock('../../api/routines', () => ({ listRoutines: vi.fn(), removeRoutine: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
const ui = vi.hoisted(() => ({ showToast: vi.fn(), openConfirm: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));

// A routine in a program can't be deleted, and Huddle says which program (Nate, 2026-12-28).
const push = { id: 1, name: 'Push Day', exercises: [] };
const doing = { startedAt: '2026-12-20T10:00:00Z', endedAt: null, trainingDays: null, entries: [] };
const program = (id, name, routineIds, mine = null) => ({
  id, name, timesAround: 1, family: false, people: [], mine,
  workouts: routineIds.map((routineId, i) => ({ id: id * 10 + i, week: 1, routineId, name: routineId === 1 ? 'Push Day' : 'Leg Day' })),
});

function Screen({ over }) {
  const { confirmDelete, deleteSheet } = useDeleteRoutine({ from: 'routine' });
  const { pathname, state } = useLocation();
  const { loading } = usePrograms(7);
  return (
    <>
      <button disabled={loading} onClick={() => confirmDelete({ ...push, ...over })}>Delete</button>
      <p data-testid="where">{`${pathname} ${state?.from}`}</p>
      {deleteSheet}
    </>
  );
}

async function tapDelete(held, over) {
  listPrograms.mockResolvedValue(held);
  renderWithQuery(<MemoryRouter><Screen over={over} /></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
}

const confirmIt = () => act(async () => ui.openConfirm.mock.calls[0][1]());
const sheet = () => screen.findByRole('dialog', { name: 'Can\'t delete "Push Day"' });

beforeEach(() => {
  vi.clearAllMocks();
  listRoutines.mockResolvedValue([push]);
  useAppState.mockReturnValue({ activePersonId: 7, routineDraft: null, clearRoutineDraft: vi.fn() });
  useAuth.mockReturnValue({ account: { id: 1, earlyAccess: ['programs'] } });
});

it('names the program in place of the question, says what to do, and opens it', async () => {
  await tapDelete([program(3, 'Strong at Home', [1, 2, 1], doing), program(4, 'Leg Month', [2])]);
  const kept = within(await sheet());
  expect(kept.getByText("It's in this program. Take it out of the program first, then you can delete it.")).toBeInTheDocument();
  expect(kept.queryByText('Leg Month')).toBeNull();
  expect(ui.openConfirm).not.toHaveBeenCalled();
  fireEvent.click(kept.getByRole('button', { name: /Strong at Home/ }));
  expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/program/3 routine');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(removeRoutine).not.toHaveBeenCalled();
});

it('names every program, a finished one and one nobody has started too', async () => {
  const finished = { ...doing, entries: [{ key: 'a', kind: 'DONE', lap: 1, week: null, workoutId: 40, happenedAt: '2026-12-21T10:00:00Z' }] };
  await tapDelete([program(3, 'Strong at Home', [2, 1]), program(4, 'Push Week', [1], finished)]);
  const kept = within(await sheet());
  expect(kept.getByText("It's in these programs. Take it out of them first, then you can delete it.")).toBeInTheDocument();
  expect(kept.getByRole('button', { name: /Strong at Home/ })).toHaveTextContent('Not started');
  expect(kept.getByRole('button', { name: /Push Week/ })).toHaveTextContent('Finished');
});

it("shows the server's words when the program is somebody else's, or newer than this device knows", async () => {
  const words = 'This routine is in Sam\'s program "Four Weeks". Take it out of that program first.';
  removeRoutine.mockRejectedValue(new ApiError(409, words));
  await tapDelete([]);
  await confirmIt();
  expect(within(await sheet()).getByText(words)).toBeInTheDocument();
  expect(ui.showToast).not.toHaveBeenCalled();
});

it('says the ordinary thing when the connection drops, and nothing about programs', async () => {
  removeRoutine.mockRejectedValue(new TypeError('Failed to fetch'));
  await tapDelete([]);
  await confirmIt();
  expect(ui.showToast).toHaveBeenCalledWith("Couldn't delete that routine.", { tone: 'error' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('says a family routine goes from everybody’s list, and what is kept', async () => {
  await tapDelete([program(4, 'Leg Month', [2])], { family: true });
  await waitFor(() => expect(ui.openConfirm).toHaveBeenCalled());
  expect(ui.openConfirm.mock.calls[0][0]).toMatch(/everyone's list.*Workouts already done are kept/);
});

it('deletes one that is in no program', async () => {
  removeRoutine.mockResolvedValue(null);
  await tapDelete([program(4, 'Leg Month', [2])]);
  await confirmIt();
  expect(removeRoutine).toHaveBeenCalledWith(7, 1);
  expect(ui.showToast).toHaveBeenCalledWith('Routine deleted');
});

it('says who is doing it, in place of the question', async () => {
  useAppState.mockReturnValue({
    activePersonId: 7, routineDraft: null, clearRoutineDraft: vi.fn(),
    activeRoutinesByPerson: { 8: { routineId: 1, routineName: 'Push Day', startedAt: new Date().toISOString(), logged: true } },
  });
  useAuth.mockReturnValue({ account: { id: 1, earlyAccess: ['programs'] }, people: [{ id: 8, name: 'Ana', isPrimary: false }] });
  await tapDelete([]);
  expect(within(await sheet()).getByText('Ana is doing Push Day now. You can delete it once Ana has finished.')).toBeInTheDocument();
  expect(ui.openConfirm).not.toHaveBeenCalled();
});

// RTN-F8: its card says "Also in Winter Strong", and the question didn't say what happens to that one.
it('says that a program keeps its own copy', async () => {
  const copy = { id: 21, name: 'Push Day', exercises: [], programId: 4, listedRoutineId: 1 };
  listRoutines.mockResolvedValue([push, copy]);
  await tapDelete([program(4, 'Winter Strong', [21])]);
  await waitFor(() => expect(ui.openConfirm).toHaveBeenCalled());
  expect(ui.openConfirm.mock.calls[0][0]).toBe("This routine will be permanently deleted. This can't be undone. Winter Strong keeps its own copy.");
});
