import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { useReducer } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createProgram, listPrograms, updateProgram } from '../../api/programs';
import { listRoutines } from '../../api/routines';
import { useAppState } from '../../context/AppStateContext';
import { renderWithQuery } from '../../test/queryWrapper';
import ProgramBuilder from './ProgramBuilder';

vi.mock('../../api/programs', () => ({ listPrograms: vi.fn(), createProgram: vi.fn(), updateProgram: vi.fn() }));
vi.mock('../../api/routines', async (original) => ({ ...(await original()), listRoutines: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { id: 1, earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Nora' }] }) }));
const showToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast, openConfirm: vi.fn() }) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));

const routine = (id, name) => ({ id, name, exercises: [{ id: id * 10, exerciseId: 1, exerciseName: 'Row' }], programId: null });
const PROGRAM = {
  id: 3, name: 'Strong at Home', note: 'Rest when you need to.', timesAround: 2, family: false, editable: true, people: [], mine: null,
  workouts: [{ id: 11, week: 1, routineId: 1, name: 'Legs' }, { id: 12, week: 2, routineId: 2, name: 'Push' }],
};

// The draft as AppStateContext keeps it: `held` is what is on the device, across a remount.
let held;
function Builder() {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const set = (next) => {
    held = next;
    redraw();
  };
  useAppState.mockReturnValue({
    activePersonId: 7, routineDraft: null, clearRoutineDraft: vi.fn(), programDraft: held,
    setProgramDraft: set, updateProgramDraft: (fn) => set(fn(held)), clearProgramDraft: () => set(null),
  });
  return <ProgramBuilder />;
}

function open(path) {
  const routes = ['new', 'new/add', ':programId/edit', ':programId/edit/add'];
  return renderWithQuery(
    <MemoryRouter initialEntries={['/app/routines', path]} initialIndex={1}>
      <Routes>
        {routes.map((r) => <Route key={r} path={`/app/routines/program/${r}`} element={<Builder />} />)}
        <Route path="/app/routines/program/:programId" element={<p>The program page</p>} />
        <Route path="/app/routines" element={<p>The list</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
const button = (name) => screen.getByRole('button', { name });
const rows = () => screen.queryAllByRole('button', { name: /^Details: / }).map((b) => b.getAttribute('aria-label').slice(9));

beforeEach(() => {
  vi.clearAllMocks();
  held = null;
  window.scrollTo = vi.fn();
  listPrograms.mockResolvedValue([PROGRAM]);
  listRoutines.mockResolvedValue([routine(1, 'Legs'), routine(2, 'Push')]);
});
afterEach(() => act(() => onlineManager.setOnline(true)));

it('makes a program: ticks routines into a week, copies the week, and says how long it is', async () => {
  createProgram.mockResolvedValue({ ...PROGRAM, id: 5 });
  open('/app/routines/program/new');
  await screen.findByRole('button', { name: 'Add workouts' });
  // Nothing to repeat yet.
  expect(screen.queryByText('Do this program')).not.toBeInTheDocument();
  fireEvent.click(button('Add workouts'));
  fireEvent.click(await screen.findByRole('button', { name: 'Push' }));
  fireEvent.click(button('Legs'));
  fireEvent.click(button('Add 2'));
  await waitFor(() => expect(rows()).toEqual(['Push (1 of 2)', 'Legs (2 of 2)']));

  fireEvent.click(button('Week 1 options'));
  fireEvent.click(button(/^Duplicate/));
  expect(screen.getByRole('group', { name: 'Times through the program' })).toHaveTextContent('Once');
  fireEvent.click(button('More times'));
  expect(screen.getByRole('group', { name: 'Times through the program' })).toHaveTextContent('Twice');
  expect(screen.getByText('4 weeks in all')).toBeInTheDocument();

  fireEvent.click(button('Save program'));
  expect(screen.getByText('Give this program a name.')).toBeInTheDocument();
  expect(createProgram).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Program name' }), { target: { value: ' Six weeks ' } });
  fireEvent.click(button('Save program'));
  expect(await screen.findByText('The program page')).toBeInTheDocument();
  expect(createProgram).toHaveBeenCalledWith(7, {
    name: 'Six weeks', note: null, timesAround: 2,
    workouts: [{ week: 1, routineId: 2 }, { week: 1, routineId: 1 }, { week: 2, routineId: 2 }, { week: 2, routineId: 1 }],
    weeks: [],
  });
  expect(held).toBeNull();
});

it('names a week, and gives one workout targets of its own', async () => {
  updateProgram.mockResolvedValue(PROGRAM);
  listPrograms.mockResolvedValue([{ ...PROGRAM, weeks: [] }]);
  listRoutines.mockResolvedValue([
    { ...routine(1, 'Legs'), exercises: [{ id: 10, exerciseId: 1, exerciseName: 'Row', targetWeight: 95, targetReps: 8, targetUnit: 'lb', targetSetCount: 3 }] },
    routine(2, 'Push'),
  ]);
  open('/app/routines/program/3/edit');
  await screen.findByRole('button', { name: 'Details: Legs (week 1, 1 of 1)' });

  fireEvent.click(button('Week 1 options'));
  fireEvent.click(button('Rename Week 1'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Easy week ' } });
  fireEvent.click(button(/^Add a note/));
  fireEvent.change(screen.getByRole('textbox', { name: 'Note for this week' }), { target: { value: 'Leave two in the tank.' } });
  fireEvent.click(button('Close'));
  expect(screen.getByText('Week 1 · Easy week')).toBeInTheDocument();

  fireEvent.click(button('Details: Legs (week 1, 1 of 1)'));
  fireEvent.click(button(/^Targets for week 1/));
  fireEvent.click(button(/^Exercise.*3 sets · 95 lb × 8/));
  const reps = screen.getByRole('textbox', { name: /^Target reps: / });
  fireEvent.change(reps, { target: { value: '5' } });
  fireEvent.blur(reps);
  fireEvent.click(button('Done'));
  expect(button(/^Exercise.*3 sets · 95 lb × 5, only this week/)).toBeInTheDocument();
  fireEvent.click(button('Done'));
  expect(button('Details: Legs (week 1, 1 of 1)')).toHaveTextContent('Its own targets');
  fireEvent.click(button('Details: Legs (week 1, 1 of 1)'));
  expect(button(/^Swap for another routine/)).toHaveTextContent('Its own targets are removed.');
  fireEvent.click(button('Close'));

  fireEvent.click(button('Save'));
  await waitFor(() => expect(updateProgram).toHaveBeenCalled());
  const [, , request] = updateProgram.mock.calls[0];
  expect(request.weeks).toEqual([{ week: 1, name: 'Easy week', note: 'Leave two in the tank.' }]);
  expect(request.workouts).toEqual([
    { id: 11, week: 1, routineId: 1, targets: [expect.objectContaining({ stepId: 10, targetWeight: 95, targetReps: 5, targetUnit: 'lb', targetSetCount: 3 })] },
    { id: 12, week: 2, routineId: 2 },
  ]);
});

it("puts a workout's targets back to the routine's", async () => {
  const theirs = [{ stepId: 10, targetWeight: null, targetReps: 5, targetRepsMax: null, targetUnit: null, targetSets: null, targetSetCount: 4 }];
  updateProgram.mockResolvedValue(PROGRAM);
  listPrograms.mockResolvedValue([{ ...PROGRAM, weeks: [], workouts: [{ ...PROGRAM.workouts[0], targets: theirs }, PROGRAM.workouts[1]] }]);
  open('/app/routines/program/3/edit');
  fireEvent.click(await screen.findByRole('button', { name: 'Details: Legs (week 1, 1 of 1)' }));
  fireEvent.click(button(/^Targets for week 1/));
  expect(button(/^Exercise.*4 sets · 5 reps, only this week/)).toBeInTheDocument();
  fireEvent.click(button('Same as the routine'));
  expect(button(/^Exercise.*No target$/)).toBeInTheDocument();
  fireEvent.click(button('Done'));
  fireEvent.click(button('Save'));
  await waitFor(() => expect(updateProgram).toHaveBeenCalled());
  expect(updateProgram.mock.calls[0][2].workouts[0].targets).toEqual([]);
});

it('a week somebody else planned shows its sets and reps, which stay under a person’s own', async () => {
  updateProgram.mockResolvedValue(PROGRAM);
  listRoutines.mockResolvedValue([{ ...routine(1, 'Legs'), exercises: [{ id: 10, exerciseId: 1, exerciseName: 'Row', plan: { setCount: 3, sets: [{ reps: 8 }] } }] }, routine(2, 'Push')]);
  const plan = [{ stepId: 10, setCount: 2, sets: [{ reps: 6, repsMax: 8 }] }];
  listPrograms.mockResolvedValue([{ ...PROGRAM, weeks: [], workouts: [{ ...PROGRAM.workouts[0], targets: null, plan }, PROGRAM.workouts[1]] }]);
  open('/app/routines/program/3/edit');
  fireEvent.click(await screen.findByRole('button', { name: 'Details: Legs (week 1, 1 of 1)' }));
  fireEvent.click(button(/^Targets for week 1/));
  fireEvent.click(button(/^Exercise.*2 sets · 6–8 reps, only this week/));
  const weight = screen.getByRole('textbox', { name: /^Target weight: / });
  fireEvent.change(weight, { target: { value: '95' } });
  fireEvent.blur(weight);
  fireEvent.click(button('Done'));
  expect(button(/^Exercise.*2 sets · 95 lb × 6–8, only this week/)).toBeInTheDocument();
  fireEvent.click(button('Same as the program'));
  expect(button(/^Exercise.*2 sets · 6–8 reps, only this week/)).toBeInTheDocument();
  fireEvent.click(button('Done'));
  fireEvent.click(button('Save'));
  await waitFor(() => expect(updateProgram).toHaveBeenCalled());
  const [saved] = updateProgram.mock.calls[0][2].workouts;
  expect(saved.targets).toEqual([]);
  expect(saved).not.toHaveProperty('plan');
});

it('keeps everything when a save is refused with no connection', async () => {
  open('/app/routines/program/3/edit');
  fireEvent.change(await screen.findByRole('textbox', { name: 'Program name' }), { target: { value: 'Stronger' } });
  act(() => onlineManager.setOnline(false));
  fireEvent.click(button('Save'));
  expect(showToast).toHaveBeenCalledWith('Saving a program needs a connection.', expect.anything());
  expect(updateProgram).not.toHaveBeenCalled();
  expect(held.name).toBe('Stronger');
  fireEvent.click(button('Cancel'));
  expect(await screen.findByText('The list')).toBeInTheDocument();
  expect(held.name).toBe('Stronger');
});

it('changes a program, and each workout keeps what was done in it', async () => {
  updateProgram.mockResolvedValue(PROGRAM);
  open('/app/routines/program/3/edit');
  await waitFor(() => expect(rows()).toEqual(['Legs (week 1, 1 of 1)', 'Push (week 2, 1 of 1)']));
  fireEvent.keyDown(button(/^Reorder: Legs/), { key: 'ArrowDown' });
  expect(rows()).toEqual(['Legs (week 2, 1 of 2)', 'Push (week 2, 2 of 2)']);
  expect(screen.getByText('Legs moved to week 2, workout 1.')).toBeInTheDocument();

  fireEvent.click(button(/^Details: Push/));
  fireEvent.click(button('Remove'));
  expect(rows()).toEqual(['Legs (week 2, 1 of 1)']);
  const [, { action }] = showToast.mock.calls.pop();
  action.onClick();
  await waitFor(() => expect(rows()).toHaveLength(2));

  fireEvent.click(button(/^Details: Push/));
  fireEvent.click(button('Swap for another routine'));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Legs' }));
  fireEvent.click(button('Save'));
  await waitFor(() => expect(held).toBeNull());
  expect(updateProgram.mock.calls[0][2].workouts).toEqual([{ id: 11, week: 2, routineId: 1 }, { id: 12, week: 2, routineId: 1 }]);
});

it('says so when the program is somebody else’s to change', async () => {
  listPrograms.mockResolvedValue([{ ...PROGRAM, editable: false }]);
  open('/app/routines/program/3/edit');
  expect(await screen.findByText('Only whoever manages this program can change it.')).toBeInTheDocument();
});
