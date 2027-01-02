import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { useReducer } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryKeys } from '../../api/queryKeys';
import { createProgram, listPrograms, updateProgram } from '../../api/programs';
import { listRoutines } from '../../api/routines';
import { useAppState } from '../../context/AppStateContext';
import { renderWithQuery } from '../../test/queryWrapper';
import { readRoutinesViews } from '../../lib/routinesView';
import ProgramBuilder from './ProgramBuilder';
import { addWorkouts, draftFromProgram } from './programDraft';

vi.mock('../../api/programs', () => ({ listPrograms: vi.fn(), createProgram: vi.fn(), updateProgram: vi.fn() }));
vi.mock('../../api/routines', async (original) => ({ ...(await original()), listRoutines: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { id: 1, earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Nora' }] }) }));
const showToast = vi.fn();
const mockOpenConfirm = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast, openConfirm: mockOpenConfirm }) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));

const routine = (id, name) => ({ id, name, exercises: [{ id: id * 10, exerciseId: 1, exerciseName: 'Row' }], programId: null });
const PROGRAM = {
  id: 3, name: 'Strong at Home', note: 'Rest when you need to.', timesAround: 1, family: false, editable: true, people: [], mine: null,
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
const week = (n) => within(screen.getByRole('group', { name: `Week ${n}` }));
const rows = () => screen.queryAllByRole('button', { name: /^Details: / }).map((b) => b.getAttribute('aria-label').slice(9));

beforeEach(() => {
  vi.clearAllMocks();
  held = null;
  sessionStorage.clear();
  window.scrollTo = vi.fn();
  listPrograms.mockResolvedValue([PROGRAM]);
  listRoutines.mockResolvedValue([routine(1, 'Legs'), routine(2, 'Push')]);
});
afterEach(() => act(() => onlineManager.setOnline(true)));

it('makes a program: a length, routines ticked into a week, and that week duplicated into the rest', async () => {
  createProgram.mockResolvedValue({ ...PROGRAM, id: 5 });
  open('/app/routines/program/new');
  const add = await screen.findByRole('button', { name: 'Add routines to week 1' });
  // Nate, 2026-12-30: a program is routines, and says so until it has one.
  expect(screen.getByText('A program is a series of routines, week by week.')).toBeInTheDocument();
  // Nate, 2026-12-30: one way to add, the routine builder's: "+ Add routines" at the foot of every week, and nowhere else.
  expect(screen.getAllByRole('button', { name: /add/i }).map((b) => b.textContent)).toEqual(['NoteAdd', ...Array(4).fill('Add routines')]);
  expect(screen.queryByRole('button', { name: /options/i })).not.toBeInTheDocument();
  fireEvent.click(button('Fewer weeks'));
  fireEvent.click(button('Fewer weeks'));
  expect(screen.getByRole('group', { name: 'Program length' })).toHaveTextContent('2 weeks');
  expect(showToast).not.toHaveBeenCalled(); // nothing was in them

  fireEvent.click(add);
  fireEvent.click(await screen.findByRole('button', { name: 'Push' }));
  fireEvent.click(button('Legs'));
  fireEvent.click(button('Add 2'));
  await waitFor(() => expect(rows()).toEqual(['Push (week 1, 1 of 2)', 'Legs (week 1, 2 of 2)']));
  expect(screen.queryByText(/^A program is/)).not.toBeInTheDocument();
  expect(week(2).getByText('Drag routines here, or add new ones.')).toBeInTheDocument();

  fireEvent.click(button('Duplicate week 1 into week 2'));
  // A closed week names what it holds.
  expect(week(2).getByText('Push, Legs')).toBeInTheDocument();
  fireEvent.click(button('Open week 2'));
  expect(rows()).toHaveLength(4);

  fireEvent.click(button('Save program'));
  expect(screen.getByText('Give this program a name.')).toBeInTheDocument();
  expect(createProgram).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Program name' }), { target: { value: ' Six weeks ' } });
  fireEvent.click(button('Save program'));
  expect(await screen.findByText('The program page')).toBeInTheDocument();
  expect(createProgram).toHaveBeenCalledWith(7, {
    name: 'Six weeks', note: null, timesAround: 1,
    workouts: [{ week: 1, routineId: 2 }, { week: 1, routineId: 1 }, { week: 2, routineId: 2 }, { week: 2, routineId: 1 }],
    weeks: [],
  });
  expect(held).toBeNull();
  expect(readRoutinesViews()).toEqual({ 7: 'programs' }); // where Back from it goes, after a relaunch too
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

  fireEvent.click(button(/^Edit Week 1/));
  fireEvent.click(button('Rename Week 1'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Easy week ' } });
  fireEvent.click(button('Add a note'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Note for this week' }), { target: { value: 'Leave two in the tank.' } });
  fireEvent.click(button('Done'));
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
  expect(button('Details: Legs (week 1, 1 of 1)')).toHaveTextContent('95 lb × 5'); // the numbers, not that it has some (Nate, 2027-01-01)
  fireEvent.click(button('Details: Legs (week 1, 1 of 1)'));
  fireEvent.click(button('Replace'));
  expect(screen.getByText('Its own targets are removed.')).toBeInTheDocument();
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
  fireEvent.click(button('Use the routine’s numbers'));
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
  fireEvent.click(button('Use the program’s numbers'));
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
  fireEvent.click(await screen.findByRole('button', { name: 'Open week 2' }));
  expect(rows()).toEqual(['Legs (week 1, 1 of 1)', 'Push (week 2, 1 of 1)']);
  fireEvent.keyDown(button(/^Reorder: Legs/), { key: 'ArrowDown' });
  expect(rows()).toEqual(['Legs (week 2, 1 of 2)', 'Push (week 2, 2 of 2)']);
  expect(screen.getByText('Legs moved to week 2, routine 1.')).toBeInTheDocument();

  fireEvent.click(button(/^Details: Push/));
  fireEvent.click(button('Remove'));
  expect(rows()).toEqual(['Legs (week 2, 1 of 1)']);
  const [, { action }] = showToast.mock.calls.pop();
  action.onClick();
  await waitFor(() => expect(rows()).toHaveLength(2));

  fireEvent.click(button(/^Details: Push/));
  fireEvent.click(button('Replace'));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Legs' }));
  fireEvent.click(button('Save'));
  fireEvent.click(button(/^Save as 1 week/)); // week 1 is empty now
  await waitFor(() => expect(held).toBeNull());
  expect(updateProgram.mock.calls[0][2].workouts).toEqual([{ id: 11, week: 2, routineId: 1 }, { id: 12, week: 2, routineId: 1 }]);
});

it('opens the week a routine is moved into with the grip’s arrow keys', async () => {
  open('/app/routines/program/3/edit');
  fireEvent.keyDown(await screen.findByRole('button', { name: /^Reorder: Legs/ }), { key: 'ArrowDown' });
  expect(rows()).toEqual(['Legs (week 2, 1 of 2)', 'Push (week 2, 2 of 2)']);
  expect(button(/^Reorder: Legs/)).toHaveFocus();
});

it('duplicates a week or one routine into the weeks picked, and says when it takes the place of something', async () => {
  open('/app/routines/program/3/edit');
  fireEvent.click(await screen.findByRole('button', { name: 'More weeks' }));
  fireEvent.click(button(/^Edit Week 1/));
  fireEvent.click(button('Duplicate'));
  fireEvent.click(button('Week 3, No routines yet'));
  expect(button('Duplicate into 1 week')).toBeInTheDocument();
  fireEvent.click(button('Week 2, Push'));
  expect(screen.getByText('Replaces what those weeks have now.')).toBeInTheDocument();
  fireEvent.click(button('Replace 2 weeks'));
  expect(week(2).getByText('Legs')).toBeInTheDocument();

  fireEvent.click(button('Details: Legs (week 1, 1 of 1)'));
  fireEvent.click(button('Duplicate'));
  fireEvent.click(button('Week 3, Legs'));
  fireEvent.click(button('Duplicate into 1 week'));
  expect(week(3).getByText('Legs, Legs')).toBeInTheDocument();
});

it('takes weeks away with their routines in one Undo, however many taps', async () => {
  open('/app/routines/program/3/edit');
  fireEvent.click(await screen.findByRole('button', { name: 'More weeks' }));
  fireEvent.click(button(/^Duplicate week 1 into week 3/));
  fireEvent.click(button('Fewer weeks'));
  expect(showToast.mock.calls.at(-1)[0]).toBe('Removed week 3');
  fireEvent.click(button('Fewer weeks'));
  const [said, { action }] = showToast.mock.calls.at(-1);
  expect(said).toBe('Removed weeks 2 and 3');
  act(() => action.onClick());
  expect(held.weeks.map((w) => w.rows.map((r) => r.name))).toEqual([['Legs'], ['Push'], ['Legs']]);
});

// Left behind by the phone's own Back, an unchanged draft showed an old program and couldn't be saved (Nate, 2027-01-01).
it('opens as the program is today when nothing was changed in it', async () => {
  const first = open('/app/routines/program/3/edit');
  await screen.findByRole('textbox', { name: 'Program name' });
  first.unmount();
  listPrograms.mockResolvedValue([{ ...PROGRAM, name: 'Stronger at Home' }]);
  open('/app/routines/program/3/edit');
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Program name' })).toHaveValue('Stronger at Home'));
});

it('says on Cancel that a routine of its own saved meanwhile stays saved', async () => {
  open('/app/routines/program/3/edit');
  await screen.findByRole('textbox', { name: 'Program name' });
  held = { ...held, routinesSaved: ['Legs'] };
  fireEvent.change(screen.getByRole('textbox', { name: 'Program name' }), { target: { value: 'Mine' } });
  fireEvent.click(button('Cancel'));
  expect(showToast).toHaveBeenCalledWith('Your changes to Legs are already saved.');
});

it('asks about weeks still empty before it saves', async () => {
  updateProgram.mockResolvedValue(PROGRAM);
  open('/app/routines/program/3/edit');
  fireEvent.click(await screen.findByRole('button', { name: 'More weeks' }));
  fireEvent.click(button('More weeks'));
  fireEvent.click(button('Save'));
  const sheet = within(screen.getByRole('dialog', { name: 'Weeks 3 and 4 are empty' }));
  expect(updateProgram).not.toHaveBeenCalled();
  expect(sheet.getByRole('button', { name: /^Duplicate weeks 1–2 into 3–4/ })).toBeInTheDocument();
  fireEvent.click(sheet.getByRole('button', { name: /^Save as 2 weeks/ }));
  await waitFor(() => expect(held).toBeNull());
  expect(updateProgram.mock.calls[0][2].workouts).toHaveLength(2);
});

// Nate, 2026-12-30, on "Do it all 3×": "I don't understand this ... Wouldn't that just be week 2?"
it('shows a program made to go around twice as the weeks it is, even in a draft kept from before', async () => {
  listPrograms.mockResolvedValue([{ ...PROGRAM, timesAround: 2 }]);
  const { unmount } = open('/app/routines/program/3/edit');
  expect(await screen.findByRole('group', { name: 'Program length' })).toHaveTextContent('4 weeks');
  expect(screen.queryByText(/times/)).not.toBeInTheDocument();
  unmount();
  held = { ...held, timesAround: 2, name: 'Kept', weeks: held.weeks.slice(0, 2) };
  open('/app/routines/program/3/edit');
  expect(await screen.findByRole('group', { name: 'Week 4' })).toBeInTheDocument();
  expect(held).toMatchObject({ timesAround: 1, name: 'Kept' });
});

it('says so when the program is somebody else’s to change', async () => {
  listPrograms.mockResolvedValue([{ ...PROGRAM, editable: false }]);
  open('/app/routines/program/3/edit');
  expect(await screen.findByText('Only whoever manages this program can change it.')).toBeInTheDocument();
});

// Duet, 2027-01-02, D40: it said "edited" of a routine whose suggested weight was taken on Log.
it('says only the targets are different where nothing else is', async () => {
  const aims = (targetWeight) => [{ id: 1, exerciseId: 5, exerciseName: 'Squat', targetWeight, targetUnit: 'lb' }];
  listRoutines.mockResolvedValue([{ ...routine(1, 'Legs'), programId: 3, listedRoutineId: 20, exercises: aims(135) }, routine(2, 'Push'), { ...routine(20, 'Legs'), exercises: aims(140) }]);
  open('/app/routines/program/3/edit/add');
  await screen.findByRole('region', { name: 'Your routines' });
  fireEvent.click(button('Legs'));
  expect(within(screen.getByRole('dialog', { name: 'Which Legs?' })).getByText('The targets for Legs are different in this program. So there are two now.')).toBeInTheDocument();
});

// Nate, 2026-12-30: a program always has its own copy of every routine, and any of them can go into another week.
// Nate, 2026-12-31: "If you build a standalone routine, why would it ever be hidden?"
it('lists every one of the person’s own once, and asks which when the program’s has been edited', async () => {
  const own = { ...routine(1, 'Legs'), programId: 3, listedRoutineId: 20, exercises: [] };
  listRoutines.mockResolvedValue([own, routine(2, 'Push'), routine(20, 'Legs'), routine(21, 'Pull')]);
  open('/app/routines/program/3/edit/add');
  const list = within(await screen.findByRole('region', { name: 'Your routines' }));
  expect(list.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Push', 'Legs', 'Pull']);
  expect(button('Legs')).toHaveTextContent('2 versions');
  fireEvent.click(button('Legs'));
  const which = within(screen.getByRole('dialog', { name: 'Which Legs?' }));
  expect(which.getByText('Legs was edited after it was added to this program. So there are two now.')).toBeInTheDocument();
  expect(which.getByRole('button', { name: /^The one in week 1/ })).toBeInTheDocument();
  fireEvent.click(which.getByRole('button', { name: /^The one on your Routines tab/ }));
  expect(button('Legs')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Legs')).toHaveTextContent('from Routines tab');
  // Again takes it off, without asking.
  fireEvent.click(button('Legs'));
  expect(button('Legs')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(button('Legs'));
  fireEvent.click(button(/^The one on your Routines tab/));
  fireEvent.click(button('Add 1'));
  await waitFor(() => expect(held.weeks[1].rows.map((r) => r.name)).toEqual(['Push', 'Legs']));
  const original = held.weeks[1].rows[1].routineId;
  expect(original).toBeLessThan(0);
  expect(held.again).toEqual({ [original]: 20 });
});

it('asks before saving over what another device changed meanwhile', async () => {
  updateProgram.mockResolvedValue(PROGRAM);
  open('/app/routines/program/3/edit');
  fireEvent.change(await screen.findByRole('textbox', { name: 'Program name' }), { target: { value: 'Mine' } });
  listPrograms.mockResolvedValue([{ ...PROGRAM, name: 'Theirs' }]);
  fireEvent.click(button('Save'));
  await waitFor(() => expect(mockOpenConfirm).toHaveBeenCalledWith('This program changed since you opened it. Saving yours replaces those changes.', expect.any(Function), expect.objectContaining({ title: 'Save yours anyway?' })));
  expect(updateProgram).not.toHaveBeenCalled();
  await act(async () => mockOpenConfirm.mock.calls[0][1]());
  expect(updateProgram).toHaveBeenCalledWith(7, 3, expect.objectContaining({ name: 'Mine' }));
});

// "Save mine" could never save: the routine was gone (Duet, 2027-01-01, R04).
it('names a routine somebody else took out meanwhile, and saves without it', async () => {
  updateProgram.mockResolvedValue(PROGRAM);
  open('/app/routines/program/3/edit');
  fireEvent.change(await screen.findByRole('textbox', { name: 'Program name' }), { target: { value: 'Mine' } });
  const [{ routineId, name }] = PROGRAM.workouts;
  const left = PROGRAM.workouts.filter((w) => w.routineId !== routineId);
  listPrograms.mockResolvedValue([{ ...PROGRAM, workouts: left }]);
  fireEvent.click(button('Save'));
  await waitFor(() => expect(mockOpenConfirm).toHaveBeenCalledWith(expect.stringContaining('taken out of this program'), expect.any(Function), expect.objectContaining({ title: `Save without ${name}?` })));
  expect(updateProgram).not.toHaveBeenCalled();
  await act(async () => mockOpenConfirm.mock.calls[0][1]());
  expect(updateProgram.mock.calls[0][2].workouts.map((w) => w.routineId)).toEqual(left.map((w) => w.routineId));
});

// It asked about a change nobody here had made (Duet, 2027-01-01, R06).
it('follows what somebody else saves until something is changed in it', async () => {
  const { queryClient: client } = open('/app/routines/program/3/edit');
  const field = await screen.findByRole('textbox', { name: 'Program name' });
  const saved = (name) => act(async () => client.setQueryData(queryKeys.programs(7), [{ ...PROGRAM, name }]));
  await saved('Theirs');
  await waitFor(() => expect(field).toHaveValue('Theirs'));
  fireEvent.change(field, { target: { value: 'Mine' } });
  await saved('Theirs again');
  expect(field).toHaveValue('Mine');
});

// One that failed once saved over the next change without a word (Duet, 2027-01-01, R02).
it('asks again after a save that failed', async () => {
  updateProgram.mockRejectedValue(new Error('offline'));
  open('/app/routines/program/3/edit');
  fireEvent.change(await screen.findByRole('textbox', { name: 'Program name' }), { target: { value: 'Mine' } });
  await act(async () => fireEvent.click(button('Save')));
  expect(updateProgram).toHaveBeenCalledTimes(1);
  expect(mockOpenConfirm).not.toHaveBeenCalled();
  listPrograms.mockResolvedValue([{ ...PROGRAM, name: 'Theirs' }]);
  await waitFor(() => {
    fireEvent.click(button('Save')); // once the first one's spinner is over
    expect(mockOpenConfirm).toHaveBeenCalledWith(expect.any(String), expect.any(Function), expect.objectContaining({ title: 'Save yours anyway?' }));
  });
  expect(updateProgram).toHaveBeenCalledTimes(1);
});

// Duet, 2027-01-01, R08.
it.each([['filled', 1], ['with weeks left empty', 2]])('makes one program however often Save is tapped, %s', async (_, length) => {
  createProgram.mockReturnValue(new Promise(() => {}));
  open('/app/routines/program/new');
  fireEvent.change(await screen.findByRole('textbox', { name: 'Program name' }), { target: { value: 'Mine' } });
  for (let n = 4; n > length; n -= 1) fireEvent.click(button('Fewer weeks'));
  fireEvent.click(button('Add routines to week 1'));
  fireEvent.click(await screen.findByRole('button', { name: /^Legs/ }));
  fireEvent.click(button('Add 1'));
  for (let tap = 1; tap <= 2; tap += 1) {
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Save program' })));
    const short = screen.queryByRole('button', { name: /^Save as 1 week/ });
    if (short) await act(async () => fireEvent.click(short));
  }
  expect(createProgram).toHaveBeenCalledTimes(1);
  expect(button('Save program')).toBeInTheDocument();
});

// A jump is kept as a week's number, which moving the weeks changes (Duet, 2026-12-31, F05; Nate: warn).
describe('moving weeks somebody is partway through', () => {
  const entries = [{ key: 'a', kind: 'GO_TO', lap: 1, week: 2, happenedAt: '2026-12-21T10:00:00Z' }];
  const mine = { startedAt: '2026-12-20T10:00:00Z', endedAt: null, trainingDays: null, entries: [] };
  const removeWeek1 = async (over) => {
    updateProgram.mockResolvedValue(PROGRAM);
    listPrograms.mockResolvedValue([{ ...PROGRAM, ...over }]);
    open('/app/routines/program/3/edit');
    fireEvent.click(await screen.findByRole('button', { name: /^Edit Week 1/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await act(async () => fireEvent.click(button('Save')));
  };

  it('says so before it saves, to somebody who jumped to a week', async () => {
    await removeWeek1({ mine: { ...mine, entries } });
    expect(mockOpenConfirm).toHaveBeenCalledWith(expect.stringContaining('You are partway through this program.'), expect.any(Function), expect.objectContaining({ title: 'Save anyway?' }));
    expect(updateProgram).not.toHaveBeenCalled();
    await act(async () => mockOpenConfirm.mock.calls[0][1]());
    expect(updateProgram).toHaveBeenCalled();
  });

  // Nate, 2027-01-01: say so and ask, rather than keep what a save takes away.
  it('says whose finished workouts a save would take out of the program', async () => {
    await removeWeek1({ mine: { ...mine, entries: [{ key: 'b', kind: 'DONE', lap: 1, week: 1, workoutId: 11, happenedAt: '2026-12-21T10:00:00Z' }] } });
    expect(mockOpenConfirm.mock.calls[0][0]).toContain('You have finished workouts in the weeks you’re changing. They stay in History and still count.');
    expect(updateProgram).not.toHaveBeenCalled();
  });

  // 2.7's end user test, PRG-F3.
  it('doesn’t say partway through to somebody who has finished it', async () => {
    const did = (workoutId, key) => ({ key, kind: 'DONE', lap: 1, week: 1, workoutId, happenedAt: '2026-12-22T10:00:00Z' });
    await removeWeek1({ mine: { ...mine, entries: [...entries, did(11, 'b'), did(12, 'c')] } });
    expect(mockOpenConfirm.mock.calls[0][0]).toContain('You have finished workouts');
    expect(mockOpenConfirm.mock.calls[0][0]).not.toContain('partway');
  });

  it('asks nothing of somebody whose place is read off the workouts alone', async () => {
    await removeWeek1({ mine });
    expect(mockOpenConfirm).not.toHaveBeenCalled();
    expect(updateProgram).toHaveBeenCalled();
  });
});

// 2.7's end user test, RTN-F3: it opened at week 1, and nothing said what was added or that it waits for Save.
it('opens at the week a routine was just added to, and says it isn’t saved', async () => {
  held = addWorkouts(draftFromProgram(PROGRAM), draftFromProgram(PROGRAM).weeks[1].key, [routine(1, 'Legs')]);
  const { key, rows: inWeek } = held.weeks[1];
  open({ pathname: '/app/routines/program/3/edit', state: { added: { weekKey: key, rowKey: inWeek[1].key } } });
  expect(await screen.findByRole('button', { name: 'Open week 1' })).toBeInTheDocument();
  expect(rows()).toEqual(['Push (week 2, 1 of 2)', 'Legs (week 2, 2 of 2)']);
  expect(screen.getAllByText('Not saved yet')).toHaveLength(1);
  expect(button('Details: Legs (week 2, 2 of 2)')).toHaveTextContent('LegsNot saved yet');
});
