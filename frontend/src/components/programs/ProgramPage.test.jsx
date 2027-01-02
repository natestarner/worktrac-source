import { cleanup, act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProgram, listPrograms, recordProgramEntry, startProgram, updateProgram } from '../../api/programs';
import { getHistoryWindow } from '../../api/sessions';
import { listRoster } from '../../api/roster';
import { listRoutines } from '../../api/routines';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { renderWithQuery } from '../../test/queryWrapper';
import Whereabouts from '../../test/Whereabouts';
import { readRoutinesViews } from '../../lib/routinesView';
import { useRoutineStart } from '../routines/useRoutineStart';
import ProgramPage from './ProgramPage';

vi.mock('../../api/programs', () => ({
  listPrograms: vi.fn(), recordProgramEntry: vi.fn(), startProgram: vi.fn(), stopProgram: vi.fn(), saveTrainingDays: vi.fn(),
  createProgram: vi.fn(), updateProgram: vi.fn(), deleteProgram: vi.fn(),
}));
vi.mock('../../api/routines', async (original) => ({ ...(await original()), listRoutines: vi.fn() }));
vi.mock('../../api/sessions', async (original) => ({ ...(await original()), getHistoryWindow: vi.fn(() => Promise.resolve({ windowStart: null, hiddenSessions: 0 })) }));
vi.mock('../../api/roster', () => ({ listRoster: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
const mockOpenConfirm = vi.fn();
const mockShowToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast: mockShowToast, openConfirm: mockOpenConfirm }) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));
vi.mock('../../hooks/useStatsFromHistory', async (original) => ({ ...(await original()), useStatsFromHistory: vi.fn() }));
let mockCanWrite = true;
let mockAccess = {};
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => mockCanWrite, ...mockAccess }) }));
let mockJoinable = new Map();
vi.mock('../routines/useJoinableGroups', () => ({ useJoinableGroups: ({ enabled }) => (enabled ? mockJoinable : new Map()) }));
vi.mock('../routines/JoinRow', () => ({ default: ({ group, routineName }) => <p>{`${group.starterName} is doing ${routineName} now`}</p> }));
let mockPlay = { run: null };
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => ({ includes: () => true, ...mockPlay }) }));
vi.mock('../routines/useRoutineStart', () => ({ useRoutineStart: vi.fn() }));

const startRoutine = vi.fn();
const routine = (id, name) => ({ id, name, exercises: [{ id: id * 10, exerciseId: 1, exerciseName: 'Row' }], programId: null });
const program = (over = {}) => ({
  id: 3, name: 'Strong at Home', note: null, timesAround: 2, family: false, managedByYou: true, people: [],
  workouts: [
    { id: 11, week: 1, routineId: 1, name: 'Legs' },
    { id: 12, week: 1, routineId: 2, name: 'Push' },
  ],
  mine: { startedAt: '2026-12-20T10:00:00Z', endedAt: null, trainingDays: null, entries: [] },
  ...over,
});

function open(held, state = null) {
  listPrograms.mockResolvedValue(held);
  listRoutines.mockResolvedValue([routine(1, 'Legs'), routine(2, 'Push')]);
  return renderWithQuery(
    <MemoryRouter initialEntries={[{ pathname: '/app/routines/program/3', state }]}>
      <Routes>
        <Route path="/app/routines/program/:programId" element={<ProgramPage />} />
        <Route path="*" element={<Whereabouts />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCanWrite = true;
  mockAccess = {};
  mockJoinable = new Map();
  mockPlay = { run: null };
  useStatsFromHistory.mockReturnValue({ history: [], live: null, status: 'loading' });
  window.scrollTo = vi.fn();
  recordProgramEntry.mockReturnValue(new Promise(() => {})); // still sending
  useAppState.mockReturnValue({ activePersonId: 7 });
  useAuth.mockReturnValue({ account: { id: 1, earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Nora' }, { id: 8, name: 'Sam' }] });
  useRoutineStart.mockReturnValue({ startRoutine, whoSheet: null });
});
afterEach(() => onlineManager.setOnline(true));

it('starts the next workout as this place in the program', async () => {
  open([program()]);
  fireEvent.click(await screen.findByRole('button', { name: 'Start Legs' }));
  expect(startRoutine).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), {
    slot: { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 11 }, people: [],
  }, { resume: false });
});

it('says a workout is under way, and opens it in place of starting it again', async () => {
  useAppState.mockReturnValue({ activePersonId: 7, activeRoutineId: 1 });
  useRoutineStart.mockReturnValue({ startRoutine, whoSheet: null, runUnderWay: { program: { programId: 3, lap: 1, week: 1, workoutId: 11 } } });
  open([program()]);
  expect(await screen.findByRole('button', { name: 'Open Legs' })).toBeInTheDocument();
  expect(screen.getByText('Under way')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start Legs' })).toBeNull();
});

// Duet, 2027-01-02, D20: "Next, Start" stood there while the routine was in the player.
it('says so from the first second of a timed one in the player, and not for somebody who isn’t in it', async () => {
  const run = { people: [{ personId: 7, program: { programId: 3, lap: 1, week: 1, workoutId: 11 } }] };
  mockPlay = { run };
  const { unmount } = open([program()]);
  expect(await screen.findByText('Under way')).toBeInTheDocument();
  unmount();
  mockPlay = { run, includes: () => false };
  open([program()]);
  expect(await screen.findByRole('button', { name: 'Start Legs' })).toBeInTheDocument();
  expect(screen.queryByText('Under way')).toBeNull();
});

it('moves on the moment a workout is skipped, before anything has been saved', async () => {
  open([program()]);
  fireEvent.click(await screen.findByRole('button', { name: 'Legs' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Skip it/ }));
  expect(await screen.findByRole('button', { name: 'Start Push' })).toBeInTheDocument();
  expect(screen.getByText('Skipped')).toBeInTheDocument();
  expect(recordProgramEntry).toHaveBeenCalledWith(7, 3, expect.objectContaining({ kind: 'SKIPPED', workoutId: 11 }));
});

it('offers to join somebody already doing the next workout, with Start quiet beside it', async () => {
  mockJoinable = new Map([['1', { groupKey: 'g', starterName: 'Sam' }]]);
  useAuth.mockReturnValue({ account: { id: 1, earlyAccess: ['programs', 'family_routines'] }, people: [{ id: 7, name: 'Nora' }] });
  open([program({ family: true })]);
  expect(await screen.findByText('Sam is doing Legs now')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start Legs' })).toHaveClass('routine-card-start--quiet');
});

// Carry on starts at once, and didn't say so (Duet, 2027-01-01, R19).
it('says which program carrying on with this one stops', async () => {
  const mine = { startedAt: '2026-12-20T10:00:00Z', trainingDays: null, entries: [] };
  const stopped = program({ mine: { ...mine, endedAt: '2026-12-22T10:00:00Z' } });
  const { unmount } = open([program({ id: 4, name: 'Short Plan', mine: { ...mine, endedAt: null } }), stopped]);
  expect(await screen.findByRole('button', { name: 'Carry on' })).toBeInTheDocument();
  expect(screen.getByText('This stops Short Plan. It keeps your place.')).toBeInTheDocument();
  unmount();
  open([stopped]);
  expect(await screen.findByRole('button', { name: 'Carry on' })).toBeInTheDocument();
  expect(screen.queryByText(/^This stops/)).toBeNull();
});

it('offers somebody who may only look nothing to change', async () => {
  mockCanWrite = false;
  open([program()]);
  expect(await screen.findByRole('button', { name: 'Legs' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^(Start|More)/ })).toBeNull();
});

it('starts one from a chosen week for the people picked, naming what each is doing now', async () => {
  startProgram.mockResolvedValue(program());
  open([program({ mine: null }), program({ id: 4, name: 'Other Plan' })]);
  fireEvent.click(await screen.findByRole('button', { name: 'Start program' }));
  const sheet = () => within(screen.getByRole('dialog'));
  await waitFor(() => expect(sheet().getAllByText(/^This stops Other Plan/)).toHaveLength(2));
  // The words a routine's start asks with.
  expect(sheet().getByText('Who’s doing this?')).toBeInTheDocument();
  fireEvent.click(sheet().getByRole('checkbox', { name: 'Sam' }));
  fireEvent.click(sheet().getByRole('button', { name: /^Start at/ }));
  fireEvent.click(sheet().getByRole('button', { name: /^Week 2/ }));
  fireEvent.click(sheet().getByRole('button', { name: /^Training days/ }));
  fireEvent.click(sheet().getByRole('button', { name: 'Monday' }));
  fireEvent.click(sheet().getByRole('button', { name: 'Done' }));
  fireEvent.click(sheet().getByRole('button', { name: 'Start program' }));
  await waitFor(() => expect(startProgram).toHaveBeenCalledWith(7, 3, { personIds: [7, 8], startAt: { lap: 2, week: 1 }, trainingDays: 1 }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

// Nate, 2027-01-01: a trainer can give clients a program, and they never learn about each other.
it('gives clients who can’t see each other a copy each, says so, and offers to let them know', async () => {
  startProgram.mockResolvedValue(program());
  useAuth.mockReturnValue({
    account: { id: 1, earlyAccess: ['programs'], plan: 'PRO', membersSeeEveryone: false, vocab: { member: 'client' } },
    people: [{ id: 7, name: 'Nora', isPrimary: true }, { id: 8, name: 'Sam' }, { id: 9, name: 'Ana' }],
  });
  listRoster.mockResolvedValue([{ personId: 8, hasLogin: true }, { personId: 9, hasLogin: false }]);
  open([program({ mine: null })]);
  listPrograms.mockImplementation(async (id) => (id === 9 ? [program({ id: 30, copyOfId: 3 })] : [program({ mine: null })]));
  fireEvent.click(await screen.findByRole('button', { name: 'Start program' }));
  const sheet = within(screen.getByRole('dialog'));
  // Ana has hers, which isn't this one.
  expect(await sheet.findByText('Doing this now. If you’ve changed it, stop it on Ana’s page first, then start it again.')).toBeInTheDocument();
  expect(sheet.getByRole('checkbox', { name: 'Ana' })).toBeDisabled();
  expect(sheet.queryByText(/own copy/)).toBeNull();
  fireEvent.click(sheet.getByRole('checkbox', { name: 'Nora' }));
  expect(sheet.queryByRole('switch', { name: 'Let them know' })).toBeNull();
  fireEvent.click(sheet.getByRole('checkbox', { name: 'Sam' }));
  expect(sheet.getByText('Each client gets their own copy and can’t see the others. Your sets and reps go along. Your weights don’t.')).toBeInTheDocument();
  expect(sheet.queryByText(/everybody’s Programs list/)).toBeNull();
  expect(await sheet.findByRole('switch', { name: 'Let them know' })).toBeChecked();
  fireEvent.click(sheet.getByRole('button', { name: 'Start program' }));
  await waitFor(() => expect(startProgram).toHaveBeenCalledWith(7, 3, expect.objectContaining({ personIds: [8], letThemKnow: true })));
});

// Nate, 2027-01-02: whoever stopped a program was told it keeps their place, whoever starts it for them again.
describe('given again to somebody who stopped it', () => {
  const stopped = { startedAt: '2026-12-20T10:00:00Z', endedAt: '2026-12-25T10:00:00Z', trainingDays: 5 };
  const did = (...workoutIds) => workoutIds.map((workoutId, i) => ({ key: `k${i}`, kind: 'DONE', lap: 1, workoutId, happenedAt: '2026-12-21T10:00:00Z' }));
  const CLIENTS = { account: { id: 1, earlyAccess: ['programs'], plan: 'PRO', membersSeeEveryone: false, vocab: { member: 'client' } }, people: [{ id: 7, name: 'Nora', isPrimary: true }, { id: 8, name: 'Sam' }, { id: 9, name: 'Ana' }] };
  const theirs = (over, mine) => program({ id: 30, copyOfId: 3, copyOfVersion: 4, mine: { ...stopped, ...mine }, ...over });
  const ask = async (sams) => {
    startProgram.mockResolvedValue(program());
    useAuth.mockReturnValue(CLIENTS);
    listRoster.mockResolvedValue([]);
    open([program({ version: 4, mine: null })]);
    listPrograms.mockImplementation(async (id) => (id === 8 ? sams : id === 7 ? [program({ version: 4, mine: null })] : []));
    fireEvent.click(await screen.findByRole('button', { name: 'Start program' }));
    const sheet = () => within(screen.getByRole('dialog'));
    fireEvent.click(sheet().getByRole('checkbox', { name: 'Nora' }));
    fireEvent.click(sheet().getByRole('checkbox', { name: 'Sam' }));
    await waitFor(() => expect(sheet().getByRole('button', { name: 'Start program' })).toBeEnabled());
    return sheet;
  };
  const asked = async (sheet) => {
    fireEvent.click(sheet().getByRole('button', { name: 'Start program' }));
    await waitFor(() => expect(startProgram).toHaveBeenCalled());
    return startProgram.mock.calls[0][2];
  };

  it('carries on from where they stopped, and says so', async () => {
    const sheet = await ask([theirs({}, { entries: did(11) })]);
    expect(sheet().getByText('Carries on after 1 of 4.')).toBeInTheDocument();
    expect(sheet().getByRole('button', { name: /^Start at.?Where they stopped$/ })).toBeInTheDocument();
    expect((await asked(sheet)).carryingOn).toEqual([8]);
  });

  it('beside somebody new, only they carry on', async () => {
    const sheet = await ask([theirs({}, { entries: did(11) })]);
    fireEvent.click(sheet().getByRole('checkbox', { name: 'Ana' }));
    expect(sheet().getByRole('button', { name: /^Start at.?Week 1$/ })).toBeInTheDocument();
    expect(await asked(sheet)).toMatchObject({ personIds: [8, 9], carryingOn: [8], startAt: { lap: 1, week: 1 } });
  });

  it('goes to a week picked here instead', async () => {
    const sheet = await ask([theirs({}, { entries: did(11) })]);
    fireEvent.click(sheet().getByRole('button', { name: /^Start at/ }));
    fireEvent.click(sheet().getByRole('button', { name: /^Week 1/ }));
    expect(sheet().queryByText(/^Carries on/)).toBeNull();
    expect(await asked(sheet)).not.toHaveProperty('carryingOn');
  });

  it('begins again after a finished one, or one made before the program changed', async () => {
    for (const held of [
      theirs({ timesAround: 1 }, { entries: did(11, 12) }),
      theirs({ copyOfVersion: 3 }, { entries: did(11) }),
    ]) {
      startProgram.mockClear();
      const sheet = await ask([held]);
      expect(sheet().queryByText(/^Carries on/)).toBeNull();
      expect(await asked(sheet)).not.toHaveProperty('carryingOn');
      cleanup();
    }
  });

  it('a finished copy is given again by stopping it, in today’s version', async () => {
    useAuth.mockReturnValue(CLIENTS);
    open([program({ version: 4, mine: null })]);
    listPrograms.mockImplementation(async (id) => (id === 8 ? [theirs({ timesAround: 1 }, { endedAt: null, entries: did(11, 12) })] : id === 7 ? [program({ version: 4, mine: null })] : []));
    fireEvent.click(await screen.findByRole('button', { name: 'Start program' }));
    expect(await screen.findByText('Finished. To start Sam again with today’s version, stop it on Sam’s page first.')).toBeInTheDocument();
  });
});

// Nate, 2027-01-01: the trainer's assistant starts clients on the trainer's program, from the trainer's own page.
describe('an assistant on the trainer’s program', () => {
  const PRACTICE = { id: 1, earlyAccess: ['programs'], plan: 'PRO', membersSeeEveryone: false, vocab: { member: 'client' } };
  const SAM = { id: 7, name: 'Sam' };
  const JORDAN = { id: 8, name: 'Jordan' };
  const ANA = { id: 9, name: 'Ana' };
  const assistant = { canWritePerson: (id) => id !== 7, hasPrivateClients: true, selfPersonId: 8 };
  const forClients = () => screen.queryByRole('button', { name: 'Start for clients' });
  beforeEach(() => listRoster.mockResolvedValue([]));

  it('starts it for the clients they tick, and nobody is ticked for them', async () => {
    startProgram.mockResolvedValue(program());
    mockAccess = assistant;
    useAuth.mockReturnValue({ account: PRACTICE, people: [SAM, JORDAN, ANA] });
    // The trainer does it themselves, on days of their own.
    open([program({ mine: { ...program().mine, trainingDays: 5 } })]);
    listPrograms.mockImplementation(async (id) => (id === 7 ? [program()] : []));
    fireEvent.click(await screen.findByRole('button', { name: 'Start for clients' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Start Strong at Home' }));
    expect(sheet.queryByRole('checkbox', { name: 'Sam' })).toBeNull();
    expect(sheet.getByRole('checkbox', { name: 'Jordan' })).not.toBeChecked();
    expect(sheet.getByRole('button', { name: 'Start program' })).toBeDisabled();
    fireEvent.click(sheet.getByRole('checkbox', { name: 'Ana' }));
    expect(sheet.getByText(/^Each client gets their own copy/)).toBeInTheDocument();
    await waitFor(() => expect(sheet.getByRole('button', { name: 'Start program' })).toBeEnabled());
    fireEvent.click(sheet.getByRole('button', { name: 'Start program' }));
    await waitFor(() => expect(startProgram).toHaveBeenCalledWith(7, 3, { personIds: [9], startAt: { lap: 1, week: 1 }, trainingDays: null }));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('Strong at Home started for Ana'));
    // Nothing else of the trainer's is theirs to change.
    expect(screen.queryByRole('button', { name: /^More: / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('names the one client there is, ticked', async () => {
    mockAccess = { ...assistant, selfPersonId: null };
    useAuth.mockReturnValue({ account: PRACTICE, people: [SAM, ANA] });
    open([program({ mine: null })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Start for clients' }));
    expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'Ana' })).toBeChecked();
  });

  it('never ticks the assistant by themselves, when every client is doing it', async () => {
    mockAccess = assistant;
    useAuth.mockReturnValue({ account: PRACTICE, people: [SAM, JORDAN, ANA] });
    open([program({ mine: null })]);
    listPrograms.mockImplementation(async (id) => (id === 9 ? [program({ id: 50, copyOfId: 3 })] : []));
    fireEvent.click(await screen.findByRole('button', { name: 'Start for clients' }));
    await screen.findByText(/^Doing this now/);
    // Again, with everybody's list on the device as it opens.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(forClients());
    expect(screen.getByText(/^Doing this now/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Jordan' })).not.toBeChecked();
  });

  it('is not there without a client, where everyone sees everyone, or for who may change it', async () => {
    const cases = [
      [assistant, PRACTICE, [SAM, JORDAN]],
      [{ ...assistant, hasPrivateClients: false }, { ...PRACTICE, membersSeeEveryone: true }, [SAM, JORDAN, ANA]],
      [{ canWritePerson: () => true, hasPrivateClients: true }, PRACTICE, [SAM, JORDAN, ANA]],
      [{ canWritePerson: () => false, hasPrivateClients: false }, PRACTICE, [SAM]],
    ];
    for (const [access, account, people] of cases) {
      mockAccess = access;
      useAuth.mockReturnValue({ account, people });
      const { unmount } = open([program()]);
      await screen.findByRole('heading', { name: 'Strong at Home' });
      expect(forClients()).toBeNull();
      unmount();
    }
  });

  it('says it needs a connection', async () => {
    mockAccess = assistant;
    useAuth.mockReturnValue({ account: PRACTICE, people: [SAM, JORDAN, ANA] });
    open([program()]);
    await screen.findByRole('button', { name: 'Start for clients' });
    act(() => onlineManager.setOnline(false));
    fireEvent.click(forClients());
    expect(mockShowToast).toHaveBeenCalledWith('Starting a program needs a connection.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

it('leaves somebody already in this program where they are', async () => {
  startProgram.mockResolvedValue(program());
  open([program({ mine: null, family: true })]);
  // Sam's list is asked for by the sheet.
  listPrograms.mockImplementation(async (id) => [program({ family: true, ...(id === 7 && { mine: null }) })]);
  fireEvent.click(await screen.findByRole('button', { name: 'Start program' }));
  const sheet = within(screen.getByRole('dialog'));
  expect(await sheet.findByText('Doing this now')).toBeInTheDocument();
  expect(sheet.getByRole('checkbox', { name: 'Sam' })).toBeDisabled();
  fireEvent.click(sheet.getByRole('button', { name: 'Start program' }));
  await waitFor(() => expect(startProgram).toHaveBeenCalledWith(7, 3, expect.objectContaining({ personIds: [7] })));
});

it('asks before a week that would undo what was done, and only then', async () => {
  const entries = [{ key: 'a', kind: 'DONE', lap: 1, workoutId: 11, routineName: 'Legs', happenedAt: '2026-12-21T10:00:00Z' }];
  open([program({ mine: { ...program().mine, entries } })]);
  const goTo = async (week) => {
    fireEvent.click(await screen.findByRole('button', { name: /^More: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Go to another week/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: week }));
  };
  await goTo(/^Week 2/);
  await waitFor(() => expect(recordProgramEntry).toHaveBeenCalledTimes(1));
  expect(mockOpenConfirm).not.toHaveBeenCalled();
  await goTo(/^Week 1/);
  expect(mockOpenConfirm).toHaveBeenCalledWith('You start again from week 1. Your workouts stay in History.', expect.any(Function), expect.objectContaining({ title: 'Go to week 1?' }));
  expect(recordProgramEntry).toHaveBeenCalledTimes(1);
});

it('says a program needs a connection only where this device never held them', async () => {
  onlineManager.setOnline(false);
  open([]);
  expect(await screen.findByText('Programs need a connection the first time.')).toBeInTheDocument();
});

// Nate, 2027-01-01: anything that stops counting what was done asks first, wherever it is tapped.
it('asks before starting over once something was done, and says what is kept', async () => {
  const entries = [{ key: 'a', kind: 'DONE', lap: 1, week: 1, workoutId: 11, routineName: 'Legs', happenedAt: '2026-12-21T10:00:00Z' }];
  open([program({ mine: { ...program().mine, entries } })]);
  fireEvent.click(await screen.findByRole('button', { name: /^More: / }));
  fireEvent.click(screen.getByRole('button', { name: /^Start over/ }));
  expect(mockOpenConfirm).toHaveBeenCalledWith('You go back to week 1. Your workouts stay in History.', expect.any(Function), expect.objectContaining({ title: 'Start Strong at Home over?' }));
  expect(recordProgramEntry).not.toHaveBeenCalled();
  cleanup();

  // On somebody else's page it is them who goes back (Duet, 2027-01-02, D47).
  mockAccess = { selfPersonId: 8 };
  open([program({ mine: { ...program().mine, entries } })]);
  fireEvent.click(await screen.findByRole('button', { name: /^More: / }));
  fireEvent.click(screen.getByRole('button', { name: /^Start over/ }));
  expect(mockOpenConfirm).toHaveBeenLastCalledWith('Nora goes back to week 1. Your workouts stay in History.', expect.any(Function), expect.anything());
});

it('adds somebody to the program from its menu, and says they started', async () => {
  startProgram.mockResolvedValue(program());
  open([program()]);
  listPrograms.mockImplementation(async (id) => (id === 7 ? [program()] : []));
  fireEvent.click(await screen.findByRole('button', { name: /^More: / }));
  fireEvent.click(screen.getByRole('button', { name: /^Add someone/ }));
  const sheet = within(screen.getByRole('dialog', { name: 'Add someone' }));
  await waitFor(() => expect(sheet.getByRole('checkbox', { name: 'Sam' })).toBeChecked());
  fireEvent.click(sheet.getByRole('button', { name: 'Start program' }));
  await waitFor(() => expect(startProgram).toHaveBeenCalledWith(7, 3, expect.objectContaining({ personIds: [8] })));
  await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('Strong at Home started for Sam'));
});

it('duplicates it from its menu, and opens the new one', async () => {
  const made = program({ id: 8, name: 'Strong at Home (copy)', mine: null });
  open([program()]);
  createProgram.mockImplementation(async () => {
    listPrograms.mockResolvedValue([made, program()]);
    return made;
  });
  fireEvent.click(await screen.findByRole('button', { name: /^More: / }));
  fireEvent.click(screen.getByRole('button', { name: /^Duplicate/ }));
  await waitFor(() => expect(createProgram).toHaveBeenCalledWith(7, expect.objectContaining({ name: 'Strong at Home (copy)', copyOf: 3 })));
  expect(await screen.findByRole('heading', { name: 'Strong at Home (copy)' })).toBeInTheDocument();
});

it('numbers a workout until it is done', async () => {
  const { container } = open([program()]);
  await screen.findByRole('button', { name: 'Start Legs' });
  expect([...container.querySelectorAll('.program-mark')].slice(0, 2).map((m) => m.textContent)).toEqual(['1', '2']);
});

it('calls a workout done by what was done, not by what the program holds now', async () => {
  const entries = [{ key: 'a', kind: 'DONE', lap: 1, workoutId: 11, routineName: 'Kettlebells', happenedAt: '2026-12-21T10:00:00Z' }];
  open([program({ mine: { ...program().mine, entries } })]);
  expect(await screen.findByRole('button', { name: 'Kettlebells' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Legs' })).toBeNull();
});

async function swapLegs(held) {
  open(held);
  fireEvent.click(await screen.findByRole('button', { name: 'Legs' }));
  fireEvent.click(await screen.findByRole('button', { name: /^Swap for another routine/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Push' }));
}

it('swaps a workout just this time: starts the other one in its place', async () => {
  await swapLegs([program()]);
  fireEvent.click(screen.getByRole('button', { name: /^Just this time/ }));
  expect(startRoutine).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }), { slot: { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 11 }, people: [] }, { resume: false });
  expect(updateProgram).not.toHaveBeenCalled();
});

// The page can have been open since before somebody else's change, and a save sends the whole program (Duet,
// 2027-01-01, R01).
it('swaps in the program as it is now, not as the page was opened', async () => {
  const meanwhile = program({ editable: true, name: 'Theirs', workouts: [{ id: 11, week: 1, routineId: 1, name: 'Legs' }, { id: 13, week: 3, routineId: 2, name: 'Push' }] });
  updateProgram.mockResolvedValue(meanwhile);
  await swapLegs([program({ editable: true })]);
  listPrograms.mockResolvedValue([meanwhile]);
  fireEvent.click(screen.getByRole('button', { name: /^Every time it comes up/ }));
  await waitFor(() => expect(updateProgram).toHaveBeenCalledWith(7, 3, expect.objectContaining({
    name: 'Theirs', workouts: [{ id: 11, week: 1, routineId: 2 }, expect.objectContaining({ id: 13, week: 3, routineId: 2 })],
  })));
});

it('changes nothing when the routine has been taken out of the program since', async () => {
  await swapLegs([program({ editable: true })]);
  listPrograms.mockClear();
  listPrograms.mockResolvedValue([program({ editable: true, workouts: [{ id: 12, week: 1, routineId: 2, name: 'Push' }] })]);
  fireEvent.click(screen.getByRole('button', { name: /^Every time it comes up/ }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Start Legs' })).toBeNull());
  expect(updateProgram).not.toHaveBeenCalled();
});

it('swaps it every time by changing the program, for whoever may', async () => {
  const swapped = program({ editable: true, workouts: [{ id: 11, week: 1, routineId: 2, name: 'Push' }, { id: 12, week: 1, routineId: 2, name: 'Push' }] });
  updateProgram.mockResolvedValue(swapped);
  await swapLegs([program({ editable: true })]);
  listPrograms.mockReturnValue(new Promise(() => {})); // after the swap's own read the refetch never comes: the saved answer is enough
  listPrograms.mockResolvedValueOnce([program({ editable: true })]);
  fireEvent.click(screen.getByRole('button', { name: /^Every time it comes up/ }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Push' })).toHaveLength(2));
  expect(updateProgram).toHaveBeenCalledWith(7, 3, expect.objectContaining({ workouts: [{ id: 11, week: 1, routineId: 2 }, { id: 12, week: 1, routineId: 2 }] }));
});

// 2.7's end user test, PRG-F5: as the builder says it.
it('says who else a swap every time is for', async () => {
  await swapLegs([program({ editable: true, family: true, people: [7, 8] })]);
  expect(screen.getByRole('button', { name: /^Every time it comes up/ })).toHaveTextContent(/Changes the program for \S+ and \S+\. What you’ve done stays as it was\./);
});

it('says first that a week’s own targets go with the routine they were for', async () => {
  const legs = { week: 1, routineId: 1, name: 'Legs' };
  await swapLegs([program({ editable: true, workouts: [{ id: 11, ...legs }, { id: 12, ...legs, week: 2, targets: [{ stepId: 9, targetReps: 8 }] }] })]);
  expect(screen.getByRole('button', { name: /^Every time it comes up/ })).toHaveTextContent('Targets set for one week of Legs are removed.');
  expect(screen.getByRole('button', { name: /^Just this time/ })).not.toHaveTextContent('Targets');
});

it('offers changing it only to whoever may', async () => {
  await swapLegs([program({ family: true, managedByYou: false, managedByName: 'Sam', editable: false })]);
  expect(screen.queryByRole('button', { name: /^Every time/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: /^More/ }));
  expect(screen.getByRole('button', { name: /^Start over/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^(Edit|Delete) program/ })).toBeNull();
});

// Nate, 2026-12-30, "Ok fix them": where a routine's own page has them.
it('has Edit and Share on the page, under way or not, for whoever may', async () => {
  const mine = { editable: true, canShare: true };
  const { unmount } = open([program(mine)]);
  expect(await screen.findByRole('button', { name: 'Share' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  unmount();
  const again = open([program({ ...mine, mine: null, shareCode: 'abc' })]);
  expect(await screen.findByRole('button', { name: 'Share link' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start program' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByTestId('whereabouts')).toHaveTextContent('/app/routines/program/3/edit');
  again.unmount();
  open([program({ mine: null })]);
  await screen.findByRole('button', { name: 'Start program' });
  expect(screen.queryByRole('button', { name: /^(Edit|Share)/ })).toBeNull();
});

// Nate, 2026-12-29, version A: "Since week 1", three exercises and the rest on a tap.
const NAMES = ['Row', 'Squat', 'Press', 'Curl'];
const twice = {
  entries: [1, 2].map((lap) => ({ key: `k${lap}`, kind: 'DONE', lap, workoutId: 11, routineName: 'Legs', happenedAt: `2026-12-2${lap}T10:30:00Z` })),
  history: [2, 1].map((lap) => ({
    id: lap, startedAt: `2026-12-2${lap}T10:00:00Z`, runs: [{ routineId: 1, routineName: 'Legs', seconds: 1800 }],
    entries: NAMES.map((exerciseName, i) => ({ exerciseId: i + 1, exerciseName, sets: [{ weight: i === 3 ? 10 : 20 * lap, reps: 8, unit: 'lb' }] })),
  })),
};

it('says what went up since week 1, from this device’s own History', async () => {
  useStatsFromHistory.mockReturnValue({ history: twice.history, live: null, status: 'ready' });
  open([program({ mine: { ...program().mine, entries: twice.entries } })]);
  const since = within(await screen.findByRole('region', { name: 'Since week 1' }));
  expect(screen.getByText('3 of 4 up')).toBeInTheDocument();
  expect(since.getAllByRole('listitem')).toHaveLength(3);
  fireEvent.click(since.getByRole('button', { name: /^All 4 exercises/ }));
  expect(since.getByRole('button', { name: 'Curl 10 lb, the same' })).toBeInTheDocument();
  fireEvent.click(since.getByRole('button', { name: 'Row 20 → 40 lb' }));
  expect(JSON.parse(screen.getByTestId('whereabouts').textContent)).toMatchObject({ pathname: '/app/trends/exercise/1', state: { from: 'program' } });
});

it('says nothing about progress until an exercise has been done twice', async () => {
  useStatsFromHistory.mockReturnValue({ history: twice.history.slice(1), live: null, status: 'ready' });
  open([program({ mine: { ...program().mine, entries: twice.entries.slice(0, 1) } })]);
  await screen.findByRole('button', { name: 'Start Push' });
  expect(screen.queryByText(/^Since week/)).toBeNull();
});

it.each([['history', '← History', '/app/history'], ['trends', '← Trends', '/app/trends'], ['log', '← Log', '/app/log']])(
  'goes back to %s when opened from there',
  async (from, words, pathname) => {
    open([program()], { from });
    fireEvent.click(await screen.findByRole('button', { name: words }));
    expect(JSON.parse(screen.getByTestId('whereabouts').textContent)).toMatchObject({ pathname });
  },
);

// Nate, 2026-12-31: opened from Programs, its way back said Routines.
it.each([['from its list', { from: 'programs' }], ['with nothing to go back to', undefined]])('goes back to Programs, opened %s', async (_, state) => {
  sessionStorage.clear();
  open([program()], state);
  fireEvent.click(await screen.findByRole('button', { name: '← Programs' }));
  expect(JSON.parse(screen.getByTestId('whereabouts').textContent)).toMatchObject({ pathname: '/app/routines' });
  expect(Object.values(readRoutinesViews())).toEqual(['programs']);
});

it('has a circle to tick off beside each workout only once it is started', async () => {
  const looked = open([program({ mine: null })]);
  await screen.findByRole('button', { name: 'Legs' });
  expect(looked.container.querySelector('.program-mark')).toBeNull();
  looked.unmount();
  const started = open([program()]);
  await screen.findByRole('button', { name: 'Legs' });
  expect(started.container.querySelector('.program-mark')).not.toBeNull();
});

// Nate asked for what was done that day (card of 2026-12-29): the sets, right in the sheet.
describe('a finished workout', () => {
  const done = (over) => program({ mine: { ...program().mine, entries: twice.entries.slice(0, 1), ...over } });
  const openLegs = async (held, name = 'Legs') => {
    open([held]);
    fireEvent.click(await screen.findByRole('button', { name }));
    return within(screen.getByRole('dialog'));
  };

  it('shows the sets done that day, not the routine as it is now, and opens the day in History', async () => {
    useStatsFromHistory.mockReturnValue({ history: twice.history, live: null, status: 'ready' });
    const sheet = await openLegs(done());
    expect(sheet.getByText(/^Week 1, workout 1 · /)).toBeInTheDocument();
    expect(sheet.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Row20lb×8'), expect.stringContaining('Squat20lb×8'), expect.stringContaining('Press20lb×8'), expect.stringContaining('Curl10lb×8'),
    ]);
    fireEvent.click(sheet.getByRole('button', { name: 'Open in History' }));
    expect(JSON.parse(screen.getByTestId('whereabouts').textContent)).toMatchObject({
      pathname: '/app/history', state: { historyDates: { from: '2026-12-21', to: '2026-12-21', backTo: 'Strong at Home', backPath: '/app/routines/program/3' } },
    });
  });

  it('has only its other choices when it was marked as done somewhere else', async () => {
    useStatsFromHistory.mockReturnValue({ history: [], live: null, status: 'ready' });
    const sheet = await openLegs(done());
    expect(sheet.queryByRole('listitem')).toBeNull();
    expect(sheet.queryByRole('button', { name: 'Open in History' })).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: /^Not done after all/ }));
    await waitFor(() => expect(recordProgramEntry).toHaveBeenCalledWith(7, 3, expect.objectContaining({ kind: 'UNDONE' })));
  });

  it('says what Free shows when the workout is from before it, in place of looking empty', async () => {
    const day = (ago) => new Date(Date.now() - ago * 24 * 60 * 60 * 1000).toISOString();
    useStatsFromHistory.mockReturnValue({ history: [], live: null, status: 'ready' });
    getHistoryWindow.mockResolvedValue({ windowStart: day(90), hiddenSessions: 4 });
    const old = structuredClone(done());
    old.mine.entries.forEach((e) => { e.happenedAt = day(100); });
    const sheet = await openLegs(old);
    expect(await sheet.findByText('Free shows the last 90 days. Anything you logged then is saved.')).toBeInTheDocument();
  });

  it('is there to read for somebody who may only look, with nothing to undo', async () => {
    mockCanWrite = false;
    useStatsFromHistory.mockReturnValue({ history: twice.history, live: null, status: 'ready' });
    const sheet = await openLegs(done());
    expect(sheet.getAllByRole('listitem')).toHaveLength(4);
    expect(sheet.queryByRole('button', { name: /^Not done/ })).toBeNull();
  });

  it('shows another routine done in its place, and opens that one', async () => {
    const swapped = [{ ...twice.entries[0], routineName: 'Push' }];
    const history = [{ ...twice.history[1], runs: [{ routineId: 2, routineName: 'Push', seconds: 1800 }] }];
    useStatsFromHistory.mockReturnValue({ history, live: null, status: 'ready' });
    open([done({ entries: swapped })]);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Push' }))[0]);
    const sheet = within(screen.getByRole('dialog', { name: 'Push' }));
    expect(sheet.getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(sheet.getByRole('button', { name: 'See the routine' }));
    expect(JSON.parse(screen.getByTestId('whereabouts').textContent)).toMatchObject({ pathname: '/app/routines/2' });
  });
});
