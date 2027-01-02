import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { startProgram } from '../../api/programs';
import { addSharedProgram } from '../../api/shared';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { usePrograms } from '../../hooks/usePrograms';
import { useSharedProgram } from '../../hooks/useSharedProgram';
import { renderWithQuery } from '../../test/queryWrapper';
import SharedProgramPage from './SharedProgramPage';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: vi.fn() }));
vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }));
vi.mock('../../hooks/useSharedProgram', () => ({ useSharedProgram: vi.fn() }));
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: vi.fn(), holdProgram: vi.fn(async () => {}), refreshProgramLists: vi.fn() }));
vi.mock('../../api/shared', () => ({ addSharedProgram: vi.fn() }));
vi.mock('../../api/programs', () => ({ listPrograms: vi.fn(async () => []), startProgram: vi.fn() }));
vi.mock('./ProgramUpdate', () => ({ ProgramUpdateSheet: () => <p>What changed</p> }));

// A shared program's page: the link people are sent (/p/:code) and the same page in the app.

const CODE = 'AbCdE12345';
const routine = (name, exerciseName) => ({ code: null, name, routineType: 'standard', rounds: 1, exercises: [{ exerciseName, trackingType: 'strength', imageKey: null }] });
const STRONG = {
  code: CODE,
  name: 'Strong at Home',
  note: 'Rest when you need to.',
  timesAround: 1,
  sharedBy: 'Pat',
  creator: null,
  workouts: [{ week: 1, routine: 0 }, { week: 2, routine: 1 }],
  routines: [routine('Push', 'Barbell Bench Press'), routine('Legs', 'Barbell Back Squat')],
};
const COPY = { id: 31, name: 'Strong at Home' };

let showToast;
let selectPerson;
let setLastTab;

function Where() {
  const { pathname, search } = useLocation();
  return (
    <>
      <p data-testid="where">{pathname + search}</p>
      <Link to="/app/history" role="button">Another tab</Link>
    </>
  );
}

const renderAt = (path) => renderWithQuery(tree(path));

function tree(path) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/p/:code" element={<SharedProgramPage />} />
        <Route path="/app/shared/program/:code" element={<SharedProgramPage inApp />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

const read = (overrides = {}) => ({ program: STRONG, loading: false, inactive: false, busy: false, unavailable: false, refetch: vi.fn(), ...overrides });
const where = () => screen.getByTestId('where').textContent;
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

async function start(pick = () => {}) {
  press('Start this program');
  const sheet = within(await screen.findByRole('dialog', { name: 'Start Strong at Home' }));
  pick(sheet);
  fireEvent.click(sheet.getByRole('button', { name: 'Start program' }));
}

describe('SharedProgramPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    window.scrollTo = vi.fn();
    Element.prototype.scrollIntoView = vi.fn();
    showToast = vi.fn();
    selectPerson = vi.fn();
    setLastTab = vi.fn();
    useAuth.mockReturnValue({ status: 'authenticated', people: [{ id: 7, name: 'Fran' }, { id: 8, name: 'Sam' }], account: { membersSeeEveryone: true } });
    useAppState.mockReturnValue({ activePersonId: 7, selectPerson, setLastTab });
    useUI.mockReturnValue({ showToast });
    useAccountAccess.mockReturnValue({ selfPersonId: 7, canWritePerson: () => true });
    useOnlineStatus.mockReturnValue(true);
    useSharedProgram.mockReturnValue(read());
    usePrograms.mockReturnValue({ allowed: true, programs: [] });
    addSharedProgram.mockResolvedValue({ program: COPY, alreadyHad: false });
    startProgram.mockResolvedValue({ ...COPY, mine: {} });
  });

  describe('signed out', () => {
    beforeEach(() => useAuth.mockReturnValue({ status: 'unauthenticated', people: [] }));

    it('shows the program and who shared it, and Start comes back here after signing up', () => {
      renderAt(`/p/${CODE}`);
      expect(screen.getByRole('heading', { name: 'Strong at Home' })).toBeInTheDocument();
      expect(screen.getByText('Shared by Pat')).toBeInTheDocument();
      expect(screen.getByText('Rest when you need to.')).toBeInTheDocument();
      press('Start this program');
      expect(where()).toBe('/register');
      expect(sessionStorage.getItem('huddle-after-sign-in')).toBe(`/p/${CODE}`);
    });

    it("says an off link isn't active", () => {
      useSharedProgram.mockReturnValue(read({ program: null, inactive: true }));
      renderAt(`/p/${CODE}`);
      expect(screen.getByText("This link isn't active")).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Start this program' })).not.toBeInTheDocument();
    });
  });

  it('goes back to Explore by name when it was opened there', () => {
    renderAt({ pathname: `/app/shared/program/${CODE}`, state: { from: 'explore' } });
    expect(screen.getByRole('button', { name: '← Explore' })).toBeInTheDocument();
  });

  it('is the page inside the app once signed in', () => {
    renderAt(`/p/${CODE}`);
    expect(where()).toBe(`/app/shared/program/${CODE}`);
  });

  // Nate, 2026-12-30: under the exercise's name alone, nobody could tell what the list was.
  it('says a step\'s alternatives are alternatives, and when one can be chosen', () => {
    const push = routine('Push', 'Superman');
    push.exercises[0].alternatives = [{ exerciseName: 'Bird Dog', trackingType: 'strength', imageKey: null, note: 'Easier on the back' }];
    useSharedProgram.mockReturnValue(read({ program: { ...STRONG, routines: [push, STRONG.routines[1]] } }));
    renderAt(`/app/shared/program/${CODE}?workout=0`);
    expect(screen.getByText('1 exercise has alternatives. Choose yours once the program is saved.')).toBeInTheDocument();
    press(/or Bird Dog/);
    const sheet = within(screen.getByRole('dialog', { name: 'Alternatives to Superman' }));
    expect(sheet.getByText('Add the program, then choose the one you do.')).toBeInTheDocument();
    expect(sheet.getAllByRole('listitem')).toHaveLength(1);
    expect(sheet.getByText('Bird Dog')).toBeInTheDocument();
  });

  it('opens every workout to look at, and comes back to the week it was on', () => {
    onTestFinished(() => window.history.replaceState(null, ''));
    window.history.replaceState({ idx: 1 }, ''); // came from Explore: ← goes back
    renderAt(`/app/shared/program/${CODE}`);
    press(/^Week 2/);
    press(/Legs/);
    expect(screen.getByRole('heading', { name: 'Legs' })).toBeInTheDocument();
    expect(screen.getByText('Barbell Back Squat')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start this program' })).not.toBeInTheDocument();
    press('← Strong at Home');
    expect(screen.getByRole('button', { name: /Legs/ })).toBeInTheDocument();
    press('← Week 1');
    expect(screen.getByRole('button', { name: /Push/ })).toBeInTheDocument();
  });

  it('adds a copy, starts it and opens it', async () => {
    renderAt(`/app/shared/program/${CODE}`);
    await start();
    await waitFor(() => expect(where()).toBe('/app/routines/program/31'));
    expect(addSharedProgram).toHaveBeenCalledWith(CODE, 7);
    expect(startProgram).toHaveBeenCalledWith(7, 31, expect.objectContaining({ personIds: [7] }));
    expect(selectPerson).not.toHaveBeenCalled();
  });

  it('stays on Starting until it has started, though the copy is in the list before', async () => {
    let land;
    startProgram.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    const { rerender, queryClient } = renderAt(`/app/shared/program/${CODE}`);
    await start();
    await waitFor(() => expect(startProgram).toHaveBeenCalled());
    usePrograms.mockReturnValue({ allowed: true, programs: [{ ...COPY, sourceShareCode: CODE }] });
    rerender(<QueryClientProvider client={queryClient}>{tree(`/app/shared/program/${CODE}`)}</QueryClientProvider>);
    expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    land({ ...COPY, mine: {} });
    await waitFor(() => expect(where()).toBe('/app/routines/program/31'));
  });

  it("doesn't pull back somebody who has gone to another tab, and says it started", async () => {
    let land;
    startProgram.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    renderAt(`/app/shared/program/${CODE}`);
    await start();
    await waitFor(() => expect(startProgram).toHaveBeenCalled());
    press('Another tab');
    land({ ...COPY, mine: {} });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Started Strong at Home'));
    expect(where()).toBe('/app/history');
    expect(selectPerson).not.toHaveBeenCalled();
  });

  it('goes over to somebody else when it is started for them alone', async () => {
    renderAt(`/app/shared/program/${CODE}`);
    await start((sheet) => {
      fireEvent.click(sheet.getByRole('checkbox', { name: /Sam/ }));
      fireEvent.click(sheet.getByRole('checkbox', { name: /Fran/ }));
    });
    await waitFor(() => expect(selectPerson).toHaveBeenCalledWith(8));
    expect(addSharedProgram).toHaveBeenCalledWith(CODE, 8);
    expect(setLastTab).toHaveBeenCalledWith('/app/routines/program/31');
    await waitFor(() => expect(where()).toBe('/app/routines/program/31'));
  });

  it('opens the copy when it was added but would not start, and says why', async () => {
    startProgram.mockRejectedValue(new Error('Fran is already doing a program.'));
    renderAt(`/app/shared/program/${CODE}`);
    await start();
    await waitFor(() => expect(where()).toBe('/app/routines/program/31'));
    expect(showToast).toHaveBeenCalledWith('Fran is already doing a program.');
  });

  it('adds it for later without starting it', async () => {
    renderAt(`/app/shared/program/${CODE}`);
    press('Add it for later');
    await waitFor(() => expect(where()).toBe('/app/routines/program/31'));
    expect(startProgram).not.toHaveBeenCalled();
  });

  // Nate, 2027-01-01: a trainer gives clients a program. From a link each of them adds it, so they never share one.
  it('adds and starts it for each of them where people are kept apart', async () => {
    useAuth.mockReturnValue({ status: 'authenticated', people: [{ id: 7, name: 'Fran' }, { id: 8, name: 'Sam' }], account: { membersSeeEveryone: false } });
    addSharedProgram.mockImplementation(async (code, id) => ({ program: { ...COPY, id: id === 7 ? COPY.id : 88 }, alreadyHad: false }));
    renderAt(`/app/shared/program/${CODE}`);
    await start((sheet) => fireEvent.click(sheet.getByRole('checkbox', { name: 'Sam' })));
    await waitFor(() => expect(startProgram).toHaveBeenCalledTimes(2));
    expect(startProgram).toHaveBeenCalledWith(7, COPY.id, expect.objectContaining({ personIds: [7] }));
    expect(startProgram).toHaveBeenCalledWith(8, 88, expect.objectContaining({ personIds: [8] }));
  });

  it('knows a copy by its link, whatever it is called now, and offers what changed since', () => {
    usePrograms.mockReturnValue({ allowed: true, programs: [{ id: 31, name: 'Mine now', sourceShareCode: CODE, updateAvailable: true }] });
    renderAt(`/app/shared/program/${CODE}`);
    expect(screen.getByText('In your programs.')).toBeInTheDocument();
    press('See what changed');
    expect(screen.getByText('What changed')).toBeInTheDocument();
    press('Open');
    expect(where()).toBe('/app/routines/program/31');
  });

  it('can be reported, except your own', () => {
    const { unmount } = renderAt(`/app/shared/program/${CODE}`);
    press('Report this program');
    expect(where()).toBe('/app/contact');
    unmount();
    usePrograms.mockReturnValue({ allowed: true, programs: [{ id: 31, name: 'Strong at Home', shareCode: CODE }] });
    renderAt(`/app/shared/program/${CODE}`);
    expect(screen.getByText('This is your program.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report this program' })).not.toBeInTheDocument();
  });

  it('is only there to read for somebody who may not change this person, or without programs', () => {
    useAccountAccess.mockReturnValue({ canWritePerson: () => false });
    const { unmount } = renderAt(`/app/shared/program/${CODE}`);
    expect(screen.queryByRole('button', { name: 'Start this program' })).not.toBeInTheDocument();
    unmount();
    useAccountAccess.mockReturnValue({ canWritePerson: () => true });
    usePrograms.mockReturnValue({ allowed: false, programs: [] });
    renderAt(`/app/shared/program/${CODE}`);
    expect(screen.queryByRole('button', { name: 'Start this program' })).not.toBeInTheDocument();
    expect(screen.getByText(/ready for your account yet/)).toBeInTheDocument();
  });
});
