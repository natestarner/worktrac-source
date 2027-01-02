import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import SharedRoutinePage from './SharedRoutinePage';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { useSharedRoutine } from '../../hooks/useSharedRoutine';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { addSharedRoutine } from '../../api/shared';
import { updateRoutine } from '../../api/routines';
import { markOnboardingPending, isOnboardingPending } from '../../lib/onboardingPending';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: vi.fn() }));
vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: vi.fn() }));
vi.mock('../../hooks/useSharedRoutine', () => ({ useSharedRoutine: vi.fn() }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn(), refreshRoutineLists: vi.fn(async () => {}) }));
vi.mock('../../hooks/useGatedMutation', () => ({
  useGatedMutation: () => ({ pending: false, online: useOnlineStatus(), run: (fn) => async (...args) => fn(...args) }),
}));
vi.mock('../../api/shared', () => ({ addSharedRoutine: vi.fn() }));
vi.mock('../../api/routines', () => ({ updateRoutine: vi.fn() }));
// The start itself, with its warnings and "Who's doing this?", is useRoutineStart.test.jsx's. Here `doing` is who
// was ticked, and `begun` the routine it was handed to begin (null: nothing begins).
let doing;
let begun;
vi.mock('./useRoutineStart', () => ({
  useRoutineStart: () => ({
    startNew: async (routine, save) => {
      begun = await save(doing);
    },
    whoSheet: null,
  }),
}));

// A shared routine's page (Duet loop 2): the link people are sent (/r/:code) and the same page in the
// app (/app/shared/:code).

const PUSH = {
  code: 'AbCdE12345',
  name: "Pat's Push Day",
  routineType: 'standard',
  rounds: 1,
  sharedBy: 'Pat',
  exercises: [
    { exerciseName: 'Barbell Bench Press', trackingType: 'strength', imageKey: null },
    { exerciseName: 'Sled Push Intervals', trackingType: 'strength', note: 'Low hips' },
  ],
};

let showToast;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderAt(path) {
  return renderWithQuery(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/r/:code" element={<SharedRoutinePage />} />
        <Route path="/app/shared/:code" element={<SharedRoutinePage inApp />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

function read(overrides = {}) {
  return { routine: PUSH, loading: false, inactive: false, busy: false, unavailable: false, refetch: vi.fn(), ...overrides };
}

describe('SharedRoutinePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    showToast = vi.fn();
    doing = [7];
    begun = undefined;
    useAuth.mockReturnValue({ status: 'authenticated', people: [{ id: 7, name: 'Fran' }], account: {} });
    useAppState.mockReturnValue({ activePersonId: 7 });
    useUI.mockReturnValue({ showToast });
    useAccountAccess.mockReturnValue({ selfPersonId: 7, canWritePerson: () => true });
    useOnlineStatus.mockReturnValue(true);
    useSharedRoutine.mockReturnValue(read());
    useRoutines.mockReturnValue(routinesAnswer({ routines: [] }));
  });

  describe('signed out', () => {
    beforeEach(() => useAuth.mockReturnValue({ status: 'unauthenticated', people: [] }));

    it('shows the routine, who shared it, and Add this routine / Sign in that come back here', () => {
      renderAt('/r/AbCdE12345');
      expect(screen.getByRole('heading', { name: "Pat's Push Day" })).toBeInTheDocument();
      expect(screen.getByText('Shared by Pat')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Add this routine' }));
      expect(screen.getByTestId('where')).toHaveTextContent('/register');
      expect(sessionStorage.getItem('huddle-after-sign-in')).toBe('/r/AbCdE12345');
    });

    it('says what Huddle runs by the kind of routine it is', () => {
      const { unmount } = renderAt('/r/AbCdE12345');
      expect(screen.getByText(/run routines like this one/)).toBeInTheDocument();
      unmount();
      useSharedRoutine.mockReturnValue(read({ routine: { ...PUSH, routineType: 'timed' } }));
      renderAt('/r/AbCdE12345');
      expect(screen.getByText(/run timed routines like this one/)).toBeInTheDocument();
    });

    it('can be reported by email, naming the link', () => {
      renderAt('/r/AbCdE12345');
      const href = decodeURIComponent(screen.getByRole('link', { name: 'Report this routine' }).getAttribute('href'));
      expect(href).toContain('mailto:support@huddle.fitness?subject=Reporting a shared routine');
      expect(href).toContain('Link: /r/AbCdE12345');
    });

    it("says an off link isn't active", () => {
      useSharedRoutine.mockReturnValue(read({ routine: null, inactive: true }));
      renderAt('/r/AbCdE12345');
      expect(screen.getByText("This link isn't active")).toBeInTheDocument();
    });

    it('an off link still leads into Huddle, and signing in does not come back to it', () => {
      useSharedRoutine.mockReturnValue(read({ routine: null, inactive: true }));
      renderAt('/r/AbCdE12345');
      expect(screen.getByRole('heading', { name: 'What is Huddle?' })).toBeInTheDocument();
      expect(screen.queryByText(/like this one/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Start free' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
      expect(sessionStorage.getItem('huddle-after-sign-in')).toBeNull();
    });

    it('says too many opens, with Try again', () => {
      const refetch = vi.fn();
      useSharedRoutine.mockReturnValue(read({ routine: null, busy: true, refetch }));
      renderAt('/r/AbCdE12345');
      expect(screen.getByText('Too many opens from this network')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(refetch).toHaveBeenCalled();
    });

    it('says it needs a connection when never read here, never a spinner', () => {
      useSharedRoutine.mockReturnValue(read({ routine: null, unavailable: true }));
      renderAt('/r/AbCdE12345');
      expect(screen.getByRole('alert')).toHaveTextContent(/Couldn’t reach Huddle.*This shared routine needs a connection the first time/);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  it('goes back to Explore by name when it was opened there', () => {
    renderAt({ pathname: '/app/shared/AbCdE12345', state: { from: 'explore' } });
    expect(screen.getByRole('button', { name: '← Explore' })).toBeInTheDocument();
  });

  it("signed in, a link that isn't active leads back to your routines, with nothing to sign up for", () => {
    useSharedRoutine.mockReturnValue(read({ routine: null, inactive: true }));
    renderAt('/app/shared/AbCdE12345');
    expect(screen.getByRole('button', { name: 'Go to your routines' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What is Huddle?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start free' })).not.toBeInTheDocument();
  });

  it('signed in, the link becomes the page inside the app', () => {
    renderAt('/r/AbCdE12345');
    expect(screen.getByTestId('where')).toHaveTextContent('/app/shared/AbCdE12345');
  });

  // Nate, 2026-12-30: a ready-made workout's button is Start, which saves it too, with adding it for later under it.
  it('Start saves the copy and begins it, leaving its own page to come back to', async () => {
    let answer;
    addSharedRoutine.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderAt('/app/shared/AbCdE12345');
    const start = screen.getByRole('button', { name: "Start Pat's Push Day" });
    expect(start).toHaveTextContent(/^Start$/);
    fireEvent.click(start);
    expect(await screen.findByRole('button', { name: "Starting Pat's Push Day" })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add it for later' })).toBeDisabled();
    answer({ alreadyHad: false, routine: { id: 22, name: "Pat's Push Day", exercises: [] } });
    await waitFor(() => expect(begun).toMatchObject({ id: 22 }));
    expect(addSharedRoutine).toHaveBeenCalledWith('AbCdE12345', 7);
    expect(updateRoutine).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Saved Pat's Push Day to your routines");
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/22');
  });

  it('starting it answers the welcome a new account from a link still has waiting', async () => {
    useAuth.mockReturnValue({ status: 'authenticated', people: [{ id: 7, name: 'Fran' }], account: { id: 42 } });
    markOnboardingPending(42);
    addSharedRoutine.mockResolvedValue({ alreadyHad: false, routine: { id: 22, exercises: [] } });
    renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: /^Start / }));
    await waitFor(() => expect(begun).toMatchObject({ id: 22 }));
    expect(isOnboardingPending(42)).toBe(false);
  });

  it('starting one already in the list begins that one, and says nothing was saved', async () => {
    addSharedRoutine.mockResolvedValue({ alreadyHad: true, routine: { id: 22, exercises: [] } });
    renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: /^Start / }));
    await waitFor(() => expect(begun).toMatchObject({ id: 22 }));
    expect(showToast).not.toHaveBeenCalled();
  });

  describe('together', () => {
    const PAIR = { status: 'authenticated', people: [{ id: 7, name: 'Fran' }, { id: 8, name: 'Sam' }], account: {} };
    const COPY = { id: 30, name: "Pat's Push Day", family: false, exercises: [] };
    beforeEach(() => {
      useAuth.mockReturnValue(PAIR);
      addSharedRoutine.mockResolvedValue({ alreadyHad: false, routine: COPY });
    });

    // Nate, 2026-12-30: "together: tap Start, tick who's in, go".
    it('ticking somebody else puts it on everyone’s list', async () => {
      doing = [7, 8];
      updateRoutine.mockResolvedValue({ ...COPY, family: true });
      renderAt('/app/shared/AbCdE12345');
      fireEvent.click(screen.getByRole('button', { name: /^Start / }));
      await waitFor(() => expect(begun).toMatchObject({ id: 30, family: true }));
      expect(addSharedRoutine).toHaveBeenCalledTimes(1);
      expect(updateRoutine).toHaveBeenCalledWith(7, 30, expect.objectContaining({ family: true }));
      expect(showToast).toHaveBeenCalledWith("Saved Pat's Push Day to everyone’s routines");
    });

    it('begins nothing when it could not be put on everyone’s list, and opens the copy it did save', async () => {
      doing = [7, 8];
      vi.spyOn(console, 'error').mockImplementation(() => {});
      updateRoutine.mockRejectedValue(new Error('down'));
      renderAt('/app/shared/AbCdE12345');
      fireEvent.click(screen.getByRole('button', { name: /^Start / }));
      await waitFor(() => expect(begun).toBeNull());
      expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/30');
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("isn't on everyone's list yet"), { tone: 'error' });
    });

    it('for one other person it is saved to theirs alone, on their Log page', async () => {
      doing = [8];
      renderAt('/app/shared/AbCdE12345');
      fireEvent.click(screen.getByRole('button', { name: /^Start / }));
      await waitFor(() => expect(begun).toMatchObject({ id: 30 }));
      expect(addSharedRoutine).toHaveBeenCalledWith('AbCdE12345', 8);
      expect(updateRoutine).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledWith("Saved Pat's Push Day to Sam’s routines");
      expect(screen.getByTestId('where')).toHaveTextContent('/app/log');
    });
  });

  it('left while it was being saved, it begins nothing', async () => {
    let answer;
    addSharedRoutine.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const page = renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: /^Start / }));
    await waitFor(() => expect(addSharedRoutine).toHaveBeenCalled());
    page.unmount();
    answer({ routine: { id: 90, name: "Pat's Push Day", exercises: [] }, alreadyHad: false });
    await waitFor(() => expect(begun).toBeNull());
    expect(showToast).toHaveBeenCalledWith("Saved Pat's Push Day to your routines");
  });

  it('Add it for later makes the copy, says so and opens it, and starts nothing', async () => {
    addSharedRoutine.mockResolvedValue({ alreadyHad: false, routine: { id: 22, name: "Pat's Push Day" } });
    renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: 'Add it for later' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/22'));
    expect(addSharedRoutine).toHaveBeenCalledWith('AbCdE12345', 7);
    expect(showToast).toHaveBeenCalledWith("Added Pat's Push Day to your routines");
    expect(begun).toBeUndefined();
  });

  it('adding a second time says it is already there', async () => {
    addSharedRoutine.mockResolvedValue({ alreadyHad: true, routine: { id: 22, name: "Pat's Push Day" } });
    renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: 'Add it for later' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Already in your routines'));
  });

  // Nate, 2026-12-29: "why do we need a 'who is it for'? Wouldn't it automatically be associated to the person pill
  // that is selected?"
  it('adding for later goes to whoever is selected at the top, said on the button, with no question', async () => {
    useAuth.mockReturnValue({ status: 'authenticated', people: [{ id: 7, name: 'Fran' }, { id: 8, name: 'Sam' }], account: {} });
    useAppState.mockReturnValue({ activePersonId: 8 });
    addSharedRoutine.mockResolvedValue({ alreadyHad: false, routine: { id: 30, name: "Pat's Push Day" } });
    renderAt('/app/shared/AbCdE12345');
    const add = screen.getByRole('button', { name: 'Add to Sam’s routines' });
    fireEvent.click(add);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/30'));
    expect(addSharedRoutine).toHaveBeenCalledWith('AbCdE12345', 8);
    expect(showToast).toHaveBeenCalledWith("Added Pat's Push Day to Sam’s routines");
  });

  it('shows a lock, not Start, for somebody this login can only look at', () => {
    useAuth.mockReturnValue({ status: 'authenticated', people: [{ id: 7, name: 'Fran' }, { id: 8, name: 'Sam' }], account: {} });
    useAppState.mockReturnValue({ activePersonId: 8 });
    useAccountAccess.mockReturnValue({ selfPersonId: 7, canWritePerson: (id) => id === 7 });
    renderAt('/app/shared/AbCdE12345');
    expect(screen.getByText('You can only look at Sam’s routines')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Start|Add)/ })).toBeNull();
  });

  it('signed in, reporting it opens Contact us', () => {
    renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: 'Report this routine' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/contact');
  });

  it('leaves somebody where they went while it was being added, instead of opening the copy there', async () => {
    let answer;
    addSharedRoutine.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const page = renderAt('/app/shared/AbCdE12345');
    fireEvent.click(screen.getByRole('button', { name: 'Add it for later' }));
    await waitFor(() => expect(addSharedRoutine).toHaveBeenCalledWith('AbCdE12345', 7));
    page.unmount(); // the next person was tapped, and their last tab opened
    answer({ routine: { id: 90, name: "Pat's Push Day" }, alreadyHad: false });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Added Pat's Push Day to Fran’s routines"));
  });

  it('your own link offers Open, not Start', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ id: 5, name: "Pat's Push Day", shareCode: 'AbCdE12345' }] }));
    renderAt('/app/shared/AbCdE12345');
    expect(screen.getByText('This is your routine.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report this routine' })).toBeNull();
    expect(screen.queryByRole('button', { name: "Start Pat's Push Day" })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/app/routines/5');
  });

  it('a routine already added says In your routines, with Open', () => {
    useRoutines.mockReturnValue(routinesAnswer({ routines: [{ id: 22, name: "Pat's Push Day", sourceName: 'Pat' }] }));
    renderAt('/app/shared/AbCdE12345');
    expect(screen.getByText('In your routines.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Start Pat's Push Day" })).toBeNull();
  });

  it('offline, Start is off and says why in words, not a tooltip', () => {
    useOnlineStatus.mockReturnValue(false);
    renderAt('/app/shared/AbCdE12345');
    expect(screen.getByRole('button', { name: "Start Pat's Push Day" })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add it for later' })).toBeNull();
    expect(screen.getByText('Saving a routine needs a connection.')).toBeInTheDocument();
  });
});
