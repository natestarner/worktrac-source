import { circuitRoutine } from '../../test/circuitRoutine';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import RoutinePage from './RoutinePage';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useRoutineStart } from './useRoutineStart';
import { useOpenBuilder } from './useOpenBuilder';
import { removeRoutine, updateRoutine } from '../../api/routines';
import { listPrograms } from '../../api/programs';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn(), refreshRoutineLists: vi.fn(() => Promise.resolve()) }));
vi.mock('../../api/programs', async (original) => ({ ...(await original()), listPrograms: vi.fn(() => Promise.resolve([])) }));
vi.mock('./useRoutineStart', () => ({ useRoutineStart: vi.fn() }));
const ui = vi.hoisted(() => ({ showToast: vi.fn(), openConfirm: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ui }));
vi.mock('../../api/routines', async (importOriginal) => ({ ...(await importOriginal()), removeRoutine: vi.fn(), updateRoutine: vi.fn() }));
vi.mock('./ShareSheet', () => ({ default: ({ routine }) => <p>{`Sharing ${routine.name}`}</p> }));
vi.mock('./useOpenBuilder', () => ({ useOpenBuilder: vi.fn() }));
let mockTimedPlay = null;
vi.mock('../../context/TimedPlayContext', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, useTimedPlay: () => mockTimedPlay ?? real.useTimedPlay() };
});

// A routine's own page (the routines list hand-off, loop 1, Dec 20, 2026).

const strongman = {
  id: 7,
  name: 'Strongman Odds',
  exercises: [
    { id: 71, exerciseId: 1, exerciseName: 'Sled Push' },
    { id: 72, exerciseId: 2, exerciseName: 'Tire Flip' },
    { id: 73, exerciseId: 3, exerciseName: 'Sandbag Shouldering' },
    { id: 74, exerciseId: 4, exerciseName: 'Keg Carry' },
    { id: 75, exerciseId: 5, exerciseName: 'Prowler Sprint' },
  ],
};
const circuit = {
  id: 9,
  name: 'Morning Circuit',
  routineType: 'timed',
  rounds: 3,
  exercises: [
    { id: 91, exerciseId: 11, exerciseName: 'Jumping Jack', section: 'warmup', stepMode: 'countdown', durationSeconds: 40 },
    { id: 92, exerciseId: 12, exerciseName: 'Push-up', stepMode: 'countdown', durationSeconds: 40 },
    { id: 93, exerciseId: 13, exerciseName: 'Plank', stepMode: 'until_done' },
    { id: 94, exerciseId: 14, exerciseName: "Child's Pose", section: 'cooldown', stepMode: 'countdown', durationSeconds: 60 },
  ],
};

let startRoutine;
let resumeRoutine;
let underWay;
let openBuilder;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderPage(id, state) {
  return renderWithQuery(
    <MemoryRouter initialEntries={['/app/start', { pathname: `/app/routines/${id}`, state }]} initialIndex={1}>
      <Routes>
        <Route path="/app/routines/:routineId" element={<RoutinePage />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

describe('RoutinePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    startRoutine = vi.fn();
    resumeRoutine = vi.fn();
    underWay = false;
    openBuilder = vi.fn();
    useAppState.mockReturnValue({ activePersonId: 7 });
    useAuth.mockReturnValue({ account: { earlyAccess: ['family_routines'] }, people: [{ id: 7, name: 'Nate' }] });
    useAccountAccess.mockReturnValue({ canWritePerson: () => true });
    useExercises.mockReturnValue({ exercises: [] });
    useRoutines.mockReturnValue(routinesAnswer({ routines: [strongman, circuit], loading: false, isFetching: false, updatedAt: 1 }));
    useRoutineStart.mockReturnValue({ startRoutine, resumeRoutine, isUnderWay: () => underWay, whoSheet: null });
    useOpenBuilder.mockReturnValue({ openBuilder });
  });
  afterEach(() => {
    mockTimedPlay = null;
    onlineManager.setOnline(true);
  });

  // TMR/JRN: its own page offered Start, a second run of the routine the person was in the middle of.
  it('opens the one you are in the middle of, in place of Start', () => {
    underWay = true;
    renderPage(7, { from: 'routines' });
    expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Open / }));
    expect(resumeRoutine).toHaveBeenCalledWith(strongman, null);
    expect(startRoutine).not.toHaveBeenCalled();
  });

  it('names where it was opened from: the Routines tab, the Log page or its progress', () => {
    const { unmount } = renderPage(7, { from: 'routines' });
    expect(screen.getByRole('button', { name: '← Routines' })).toBeInTheDocument();
    unmount();
    renderPage(7, { from: 'log' });
    expect(screen.getByRole('button', { name: '← Log' })).toBeInTheDocument();
    cleanup();
    renderPage(7, { from: 'progress' });
    expect(screen.getByRole('button', { name: '← Progress' })).toBeInTheDocument();
  });

  // The same rule as the card's ⋯ menu: the server's canShare, whoever is looking.
  it('shares a routine the server says can be shared, and no other', () => {
    renderPage(7);
    expect(screen.queryByRole('button', { name: /^Share/ })).toBeNull();
  });

  it.each([
    [undefined, 'Share'],
    ['abc123defg', 'Share link'],
  ])('opens the share sheet (link: %s) from "%s"', (shareCode, name) => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...strongman, canShare: true, shareCode }], loading: false, isFetching: false, updatedAt: 1 }));
    renderPage(7);
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByText('Sharing Strongman Odds')).toBeInTheDocument();
  });

  it('greys Share out offline, as the menu does', () => {
    onlineManager.setOnline(false);
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...strongman, canShare: true }], loading: false, isFetching: false, updatedAt: 1 }));
    renderPage(7);
    expect(screen.getByRole('button', { name: 'Share' })).toBeDisabled();
  });

  // Nate, 2026-12-29 ("This feels great"): one line right after adding, and nowhere else.
  describe('right after adding one', () => {
    const household = { account: { earlyAccess: ['family_routines'] }, people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Max' }] };
    const added = (routine = {}, state = { justAdded: true }) => {
      useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...strongman, ...routine }], loading: false, isFetching: false, updatedAt: 1 }));
      return renderPage(7, state);
    };
    beforeEach(() => useAuth.mockReturnValue(household));

    it('offers to share it with the family in one tap, and to undo that', async () => {
      const { unmount } = added();
      expect(screen.getByText('Doing it together?')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Share with family' }));
      await waitFor(() => expect(updateRoutine).toHaveBeenCalledTimes(1));
      const [personId, routineId, request] = updateRoutine.mock.calls[0];
      expect([personId, routineId, request.family, request.name]).toEqual([7, 7, true, 'Strongman Odds']);
      // The same steps, by their ids: only who has it changes.
      expect(request.exercises.map((e) => e.id)).toEqual([71, 72, 73, 74, 75]);
      unmount();

      added({ family: true });
      expect(screen.getByText('On everyone’s list')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(updateRoutine).toHaveBeenCalledTimes(2));
      expect(updateRoutine.mock.calls[1][2].family).toBe(false);
    });

    it('says "group" on a Pro account', () => {
      useAuth.mockReturnValue({ ...household, account: { ...household.account, vocab: { group: 'group' } } });
      added();
      expect(screen.getByRole('button', { name: 'Share with group' })).toBeInTheDocument();
    });

    it.each([
      ['opened any other way', {}, null, household],
      ['somebody else manages it', { editable: false }, undefined, household],
      ['on your own', {}, undefined, { ...household, people: [{ id: 7, name: 'Nate' }] }],
      ['clients can’t see each other', {}, undefined, { ...household, account: { ...household.account, membersSeeEveryone: false } }],
      ['family routines aren’t on', {}, undefined, { ...household, account: {} }],
    ])('is not there when %s', (_, routine, state, auth) => {
      useAuth.mockReturnValue(auth);
      added(routine, state);
      expect(screen.getByRole('heading', { name: 'Strongman Odds' })).toBeInTheDocument();
      expect(screen.queryByText('Doing it together?')).toBeNull();
    });
  });

  it('shows the first four exercises in the strip, as initials where there is no drawing', () => {
    const { container } = renderPage(7);
    const strip = [...container.querySelectorAll('.routine-page-strip .routine-drawing')];
    expect(strip.map((d) => d.textContent)).toEqual(['SP', 'TF', 'SS', 'KC']);
    expect(container.querySelector('.routine-page-strip')).toHaveAttribute('aria-hidden', 'true');
  });

  it('lists every step, names only, on a standard routine', () => {
    renderPage(7);
    expect(screen.getByRole('heading', { name: 'Strongman Odds' })).toBeInTheDocument();
    expect(document.querySelector('.routine-page-meta')).toHaveTextContent('5 exercises · Self-paced');
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(steps.querySelectorAll('li')).toHaveLength(5);
    expect(screen.queryByText('Until done')).toBeNull();
  });

  it('says every tag, then whose it is, above the name', () => {
    const routine = { ...strongman, tags: ['Hotel', 'Grip', 'HIIT'], family: true, sourceName: 'Huddle', managedByName: 'Nate', shareCode: 'abc' };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, isFetching: false, updatedAt: 1 }));
    const { container } = renderPage(7);
    expect([...container.querySelectorAll('.type-line > span')].map((el) => el.textContent)).toEqual([
      'HIIT', 'Grip', 'Hotel', 'Family', 'From Huddle', 'Managed by Nate', 'Shared',
    ]);
  });

  it('lays a timed routine out in its sections, with the rounds and each step\'s time', () => {
    renderPage(9);
    expect(screen.getByRole('group', { name: 'Warm-up' })).toHaveTextContent('Jumping Jack0:40');
    const workout = screen.getByRole('group', { name: 'Superset' });
    expect(workout).toHaveTextContent('Superset3 rounds');
    expect(workout).toHaveTextContent('Plank');
    expect(workout).toHaveTextContent('Until done');
    expect(screen.getByRole('group', { name: 'Cool-down' })).toHaveTextContent("Child's Pose1:00");
  });

  // Nate, 2026-12-26: the builder's and the player's look, which has targets, rests and the rest between rounds.
  it('says the targets, the rests, and the rest between rounds', () => {
    const [jacks, pushUp, plank, pose] = circuit.exercises;
    const planned = {
      ...circuit,
      roundRestSeconds: 60,
      exercises: [
        { ...jacks, restAfterSeconds: 30 },
        { ...pushUp, restAfterSeconds: 15, targetReps: 10, targetWeight: 20, targetUnit: 'lb' },
        { ...plank, restAfterSeconds: 45, targetReps: 8, ownTarget: false },
        pose,
      ],
    };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [planned], loading: false, isFetching: false, updatedAt: 1 }));
    const { container } = renderPage(9);
    const workout = screen.getByRole('group', { name: 'Superset' });
    expect(workout).toHaveTextContent('Rest between rounds1:00');
    // Rests that are run: none after a section's last step. Someone else's target is never shown as yours.
    expect([...container.querySelectorAll('.plan-rest')].map((r) => r.textContent)).toEqual(['Rest 0:15']);
    expect([...container.querySelectorAll('.routine-page-step-target')].map((t) => t.textContent)).toEqual(['20 lb × 10']);
    // In the household's unit now, whatever it was written in (2.7's end user test, JRN-F4).
    useAuth.mockReturnValue({ account: { defaultUnit: 'kg' }, people: [{ id: 7, name: 'Nate' }] });
    renderPage(9);
    expect(screen.getByText('9 kg × 10')).toBeInTheDocument();
  });

  // Nate, 2026-12-28: only a circuit has a box; the exercises around it are rows, several sets of one too.
  it('draws exercises on their own as one plain list beside the circuits', () => {
    const [, ...full] = circuitRoutine().exercises;
    const routine = {
      ...circuit,
      rounds: 1,
      circuits: [
        { id: 1, rounds: 3, roundRestSeconds: 60 },
        { id: 2, rounds: 3, roundRestSeconds: 30, restAfterSeconds: 90 },
        { id: 3, rounds: 1 },
      ],
      exercises: full.slice(0, 4).map((step, i) => ({ ...step, circuitId: [1, 1, 2, 3][i] })),
    };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [routine], loading: false, isFetching: false, updatedAt: 1 }));
    const { container } = renderPage(9);
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Superset', 'Workout']);
    const [box, list] = container.querySelectorAll('.routine-list');
    expect(box).toHaveTextContent('Superset3 rounds');
    expect(list.querySelector('.routine-repeats-label')).toBeNull();
    expect([...list.querySelectorAll('.routine-step')].map((row) => row.textContent)).toEqual([
      expect.stringMatching(/Plank3 sets · rest 0:30 between0:40Rest 1:30$/),
      expect.stringMatching(/Crunch0:40$/),
    ]);
  });

  // Nate, 2026-12-28: timed and self-paced match.
  it('heads the warm-up and cool-down of a self-paced routine, with no rounds from when it was timed', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...circuit, routineType: 'standard' }], loading: false, isFetching: false, updatedAt: 1 }));
    renderPage(9);
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Warm-up', 'Workout', 'Cool-down']);
    expect(screen.getByRole('region', { name: 'Steps' })).not.toHaveTextContent('3 rounds');
  });

  it("says a self-paced routine's targets", () => {
    const [sled, ...others] = strongman.exercises;
    const planned = { ...strongman, exercises: [{ ...sled, targetSetCount: 3, targetReps: 12 }, ...others] };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [planned], loading: false, isFetching: false, updatedAt: 1 }));
    renderPage(7);
    expect(screen.getByRole('region', { name: 'Steps' })).toHaveTextContent('3 sets · 12 reps');
  });

  it('starts the routine and opens it in the builder', () => {
    renderPage(7);
    fireEvent.click(screen.getByRole('button', { name: 'Start Strongman Odds' }));
    expect(startRoutine).toHaveBeenCalledWith(strongman, null);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(openBuilder).toHaveBeenCalledWith(7);
  });

  it('greys Edit offline but still starts', () => {
    renderPage(7);
    act(() => onlineManager.setOnline(false));
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start Strongman Odds' })).not.toBeDisabled();
  });

  it('offers no Edit on a family routine someone else manages, and Your targets only when timed', () => {
    useRoutines.mockReturnValue(routinesAnswer({
      routines: [{ ...circuit, family: true, editable: false, managedByName: 'Sam', managedByYou: false }],
      loading: false,
      isFetching: false,
      updatedAt: 1,
    }));
    renderPage(9);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Your targets' })).toBeInTheDocument();
    expect(screen.getByText('Managed by Sam')).toBeInTheDocument();
  });

  // Whose it is, with a lock, where Start would be (Duet loop 5, N23, round 2).
  it("shows the owner's routine with a lock for someone this login cannot log for", () => {
    useAccountAccess.mockReturnValue({ canWritePerson: () => false });
    const { container } = renderPage(7);
    expect(container.querySelector('.routine-page-viewonly')).toHaveTextContent('Nate’s routine');
    expect(container.querySelector('.routine-page-viewonly svg')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  });

  // The routine already in this phone's player opens it, never starts it over (Duet, Dec 16).
  it('opens the player in place of Start for the routine already in it', () => {
    const openPlayer = vi.fn();
    mockTimedPlay = { run: { routineId: 9 }, includes: (id) => id === 7, openPlayer };
    renderPage(9);
    expect(screen.queryByRole('button', { name: 'Start Morning Circuit' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open in the player' }));
    expect(openPlayer).toHaveBeenCalled();
    expect(startRoutine).not.toHaveBeenCalled();
  });

  // Duet, 2026-12-25: a Group routine started for one client, with nothing saying why.
  it('says a routine for the group starts for one person while privacy is Private, to the account holder only', () => {
    const account = { earlyAccess: ['family_routines'], membersSeeEveryone: false, vocab: { member: 'client', group: 'group' } };
    const people = [{ id: 7, name: 'Nate' }, { id: 8, name: 'Sam' }];
    const family = { ...strongman, family: true };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [family], loading: false, isFetching: false, updatedAt: 1 }));
    useAuth.mockReturnValue({ account, people });
    const first = renderPage(family.id);
    expect(screen.getByText(/Starts for one person at a time while/)).toHaveTextContent('Client privacy is Private.');
    expect(screen.getByRole('link', { name: 'Client privacy' })).toHaveAttribute('href', '/app/settings/privacy');
    first.unmount();

    useAuth.mockReturnValue({ account: { ...account, membersSeeEveryone: true }, people });
    const shared = renderPage(family.id);
    expect(screen.queryByText(/Starts for one person at a time/)).toBeNull();
    shared.unmount();

    useAuth.mockReturnValue({ account, people });
    useAccountAccess.mockReturnValue({ canWritePerson: () => true, isMember: true });
    renderPage(family.id);
    expect(screen.queryByText(/Starts for one person at a time/)).toBeNull();
  });

  // Nate, 2026-12-28: Delete was only in the card's ⋯ on the list.
  describe('the ⋯ menu, with Delete', () => {
    const list = (routine) => routinesAnswer({ routines: [routine], loading: false, isFetching: false, updatedAt: 1, refetch: vi.fn() });
    const openMenu = (name) => {
      fireEvent.click(screen.getByRole('button', { name: `More: ${name}` }));
      return within(screen.getByRole('group', { name: `Options for ${name}` }));
    };
    // Delete, then "Delete" in the question.
    const deleteIt = async () => {
      fireEvent.click(openMenu('Strongman Odds').getByRole('button', { name: 'Delete' }));
      expect(removeRoutine).not.toHaveBeenCalled();
      const [message, confirm, options] = ui.openConfirm.mock.calls[0];
      expect(options.title).toBe('Delete "Strongman Odds"?');
      expect(message).toBe("This routine will be permanently deleted. This can't be undone.");
      await act(async () => confirm());
    };

    beforeEach(() => {
      removeRoutine.mockResolvedValue(undefined);
      useRoutines.mockReturnValue(list(strongman));
      useAppState.mockReturnValue({ activePersonId: 7, routineDraft: null, clearRoutineDraft: vi.fn() });
    });
    afterEach(() => window.history.replaceState(null, ''));

    it.each(['routines', 'log'])('deletes it, says so, and goes back to the list it came from (%s)', async (from) => {
      // What BrowserRouter keeps: there is a screen to go back to.
      window.history.replaceState({ idx: 1 }, '');
      renderPage(7, { from });
      await deleteIt();
      expect(removeRoutine).toHaveBeenCalledWith(7, 7);
      expect(ui.showToast).toHaveBeenCalledWith('Routine deleted');
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/app/start'));
    });

    it('goes to Routines when Back would be another page about the same routine', async () => {
      window.history.replaceState({ idx: 1 }, '');
      renderPage(7, { from: 'progress' });
      await deleteIt();
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/app/routines'));
    });

    it("stays, with the server's reason, when it is refused", async () => {
      removeRoutine.mockRejectedValue(Object.assign(new Error('Only whoever manages this family routine can delete it.'), { status: 403 }));
      renderPage(7, { from: 'routines' });
      await deleteIt();
      expect(ui.showToast).toHaveBeenCalledWith('Only whoever manages this family routine can delete it.', { tone: 'error' });
      expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/7');
    });

    it('drops unsaved changes to it, and nobody else’s', async () => {
      const clearRoutineDraft = vi.fn();
      useAppState.mockReturnValue({ activePersonId: 7, routineDraft: { routineId: 9 }, clearRoutineDraft });
      const first = renderPage(7);
      await deleteIt();
      expect(clearRoutineDraft).not.toHaveBeenCalled();
      first.unmount();
      ui.openConfirm.mockClear();
      removeRoutine.mockClear();
      useAppState.mockReturnValue({ activePersonId: 7, routineDraft: { routineId: 7 }, clearRoutineDraft });
      renderPage(7);
      await deleteIt();
      expect(clearRoutineDraft).toHaveBeenCalled();
    });

    it('greys Delete offline and says why', () => {
      onlineManager.setOnline(false);
      renderPage(7);
      const menu = openMenu('Strongman Odds');
      expect(menu.getByRole('button', { name: /^Delete/ })).toBeDisabled();
      expect(menu.getByText('Deleting a routine needs a connection.')).toBeInTheDocument();
    });

    it('has no Delete on a family routine someone else manages', () => {
      useRoutines.mockReturnValue(list({ ...strongman, family: true, editable: false }));
      renderPage(7);
      const menu = openMenu('Strongman Odds');
      expect(menu.queryByRole('button', { name: 'Delete' })).toBeNull();
      expect(menu.getByRole('button', { name: 'View progress' })).toBeInTheDocument();
    });
  });

  it('says so when the routine is not in the list', () => {
    renderPage(404);
    expect(screen.getByText("This routine isn't in your list.")).toBeInTheDocument();
  });

  it('says routines need a connection on a device that never held them', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [], loading: false, unavailable: true, isFetching: false, updatedAt: 0 }));
    renderPage(7);
    expect(screen.getByText('Routines need a connection the first time.')).toBeInTheDocument();
    expect(screen.queryByText("This routine isn't in your list.")).toBeNull();
  });

  // Duet loop 3: a step note is a quiet line UNDER the step's row (picture, name, time), full
  // width, with its line breaks kept -- not squeezed beside "Until done".
  it("puts a step's note under its row, line breaks kept", () => {
    const noted = {
      ...circuit,
      id: 11,
      exercises: [{ ...circuit.exercises[2], note: 'Elbows at 45 degrees.\nFull lockout at the top.' }],
    };
    useRoutines.mockReturnValue(routinesAnswer({ routines: [noted], loading: false, isFetching: false, updatedAt: 1 }));
    const { container } = renderPage(11);

    const note = container.querySelector('.routine-page-step-note');
    expect(note.textContent).toBe('Elbows at 45 degrees.\nFull lockout at the top.');
    const row = container.querySelector('.routine-page-step-row');
    expect(row).toHaveTextContent('Plank');
    expect(row).toHaveTextContent('Until done');
    expect(row.contains(note)).toBe(false);
    expect(note.parentElement).toBe(row.parentElement);
  });

  // Started on its own, a workout counted for nothing in the program, and somebody new thought they had begun
  // (Duet, 2026-12-31, F10; Nate: yes).
  describe('opened from a program', () => {
    const slot = { programId: 3, lap: 1, week: 1, weekNumber: 1, workoutId: 11 };
    const program = (mine) => ({ id: 3, name: 'Plan', timesAround: 1, people: [], workouts: [{ id: 11, week: 1, routineId: 7, name: 'Strongman Odds' }], mine });
    const mine = { startedAt: '2026-12-20T10:00:00Z', endedAt: null, trainingDays: null, entries: [] };
    const open = (held) => {
      useAuth.mockReturnValue({ account: { earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Nate' }] });
      listPrograms.mockResolvedValue([held]);
      renderPage(7, { slot });
    };

    it.each([
      ['Start program', null],
      ['Continue program', { ...mine, endedAt: '2026-12-21T10:00:00Z' }],
    ])('offers "%s", never the workout alone, to somebody who is not doing it', async (name, held) => {
      open(program(held));
      expect(await screen.findByRole('button', { name })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Start Strongman Odds' })).toBeNull();
    });

    it('starts the workout as that place in it, for somebody who is', async () => {
      open(program(mine));
      await waitFor(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Start Strongman Odds' }));
        expect(startRoutine).toHaveBeenLastCalledWith(expect.objectContaining({ id: 7 }), { slot, people: [] });
      });
    });

    // From Log's card, Trends, its address, or back on this person: nothing says which workout, and the page had the
    // routine's own numbers and a Start that counted for nothing (Duet, 2027-01-01, R09 and R11).
    describe('without being told which workout', () => {
      const targets = [{ stepId: 71, targetWeight: 95, targetReps: 8, targetUnit: 'lb' }];
      const weeks = [{ id: 11, week: 1, routineId: 7, name: 'Strongman Odds' }, { id: 12, week: 2, routineId: 7, name: 'Strongman Odds', targets }, { id: 13, week: 3, routineId: 9, name: 'Morning Circuit' }];
      const done = (workoutId) => ({ key: `k${workoutId}`, kind: 'DONE', lap: 1, workoutId, happenedAt: `2026-12-${workoutId + 10}T10:00:00Z` });
      const openAlone = (held) => {
        useAuth.mockReturnValue({ account: { earlyAccess: ['programs'] }, people: [{ id: 7, name: 'Nate' }] });
        useRoutines.mockReturnValue(routinesAnswer({ routines: [{ ...strongman, programId: 3 }], loading: false, isFetching: false, updatedAt: 1 }));
        listPrograms.mockResolvedValue([{ ...program(held), workouts: weeks }]);
        renderPage(7, { from: 'log' });
      };
      const startsAs = async (from) => waitFor(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Start Strongman Odds' }));
        expect(startRoutine).toHaveBeenLastCalledWith(expect.objectContaining({ id: 7 }), from);
      });

      it('still offers the program to somebody who is not doing it', async () => {
        openAlone(null);
        expect(await screen.findByRole('button', { name: 'Start program' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start Strongman Odds' })).toBeNull();
      });

      it('is their next workout, with that week’s targets', async () => {
        openAlone({ ...mine, entries: [done(11)] });
        expect(await screen.findByText('Week 2, with its own targets.')).toBeInTheDocument();
        expect(screen.getByText(/95 lb/)).toBeInTheDocument();
        await startsAs({ slot: { programId: 3, lap: 1, week: 2, weekNumber: 2, workoutId: 12 }, people: [] });
      });

      it('is the routine alone when something else is next', async () => {
        openAlone({ ...mine, entries: [done(11), done(12)] });
        await act(async () => {});
        expect(screen.queryByText(/with its own targets/)).toBeNull();
        await startsAs(null);
      });
    });

    it('offers nothing to start to somebody who may only look', async () => {
      useAccountAccess.mockReturnValue({ canWritePerson: () => false });
      open(program(null));
      await screen.findByText(/View only|Nate’s routine/);
      expect(screen.queryByRole('button', { name: /Start/ })).toBeNull();
    });
  });
});
