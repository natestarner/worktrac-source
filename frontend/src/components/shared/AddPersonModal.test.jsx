import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import AddPersonModal from './AddPersonModal';
import { addPerson } from '../../api/people';
import { addAndInviteLogin } from '../../api/logins';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';
import Whereabouts from '../../test/Whereabouts';

vi.mock('../../api/people', () => ({ addPerson: vi.fn() }));
vi.mock('../../api/logins', () => ({ addAndInviteLogin: vi.fn() }));

// Adding a person is a Tier-3 write and now routes through useGatedMutation, which composes useUI
// (failure toast) and useOnlineStatus (offline gate). Mocked rather than wrapped in real
// providers, matching the convention every other component test here uses.
const showToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));
vi.mock('../../hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
const running = vi.hoisted(() => ({ now: false }));
vi.mock('../../hooks/useWorkoutRunning', () => ({ useWorkoutRunning: () => running.now }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));

const renderInRouter = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('AddPersonModal validation', () => {
  let refreshPeople;
  let selectPerson;

  beforeEach(() => {
    vi.clearAllMocks();
    addPerson.mockResolvedValue({ id: 5 });
    refreshPeople = vi.fn().mockResolvedValue();
    selectPerson = vi.fn();
    useAuth.mockReturnValue({ refreshPeople });
    useAppState.mockReturnValue({ selectPerson });
  });

  it('shows an error and does not add a person when the name is blank', async () => {
    render(<AddPersonModal onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
    expect(addPerson).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Sam' } });
    expect(screen.queryByText('Enter a name.')).not.toBeInTheDocument();
  });

  it('adds the person once a name is provided', async () => {
    const onClose = vi.fn();
    render(<AddPersonModal onClose={onClose} />);

    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(addPerson).toHaveBeenCalledWith('Sam', 'terracotta'));
    expect(selectPerson).toHaveBeenCalledWith(5);
    expect(onClose).toHaveBeenCalled();
  });

  it('starts on the first color nobody has, and adds with the one chosen instead', async () => {
    useAuth.mockReturnValue({ refreshPeople, people: [{ id: 1, name: 'Nate', color: 'terracotta' }] });
    render(<AddPersonModal onClose={vi.fn()} />);
    expect(screen.getByText('Profile color')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Sam' } });
    expect(screen.getByText('Blue')).toBeInTheDocument();
    expect(screen.getByText('Sam\u2019s color')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change color' }));
    fireEvent.click(screen.getByRole('button', { name: 'Olive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(addPerson).toHaveBeenCalledWith('Sam', 'olive'));
  });

  // Return adds through the browser's implicit submission, which clicks the form's submit button,
  // so Return and a tap share Add's onClick. jsdom doesn't perform implicit submission
  // (dialog-scroll-lock.spec.ts presses Return in a real browser); this pins the shape it needs.
  // Duet, 2026-12-18 (F15): a full plan read "Couldn't add that person." with no reason.
  it("says the plan's own reason when the server refuses the add", async () => {
    addPerson.mockRejectedValue(Object.assign(new Error('Your plan covers 5 clients. Move up a plan to add more.'), { status: 409 }));
    const onClose = vi.fn();
    render(<AddPersonModal onClose={onClose} />);

    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(
      'Your plan covers 5 clients. Move up a plan to add more.', { tone: 'error' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('makes Add the form\'s submit button, and keeps Cancel from submitting', () => {
    render(<AddPersonModal onClose={vi.fn()} />);
    const form = screen.getByPlaceholderText('Name').closest('form');
    expect(form).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Add' })).toHaveAttribute('type', 'submit');
    expect(form).toContainElement(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('type', 'button');
  });

  it('does not reload the page when the form submits', () => {
    render(<AddPersonModal onClose={vi.fn()} />);
    const form = screen.getByPlaceholderText('Name').closest('form');
    const event = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(addPerson).not.toHaveBeenCalled();
  });

  // ⚠️ THE ROSTER DERIVES FROM PEOPLE TOO, same reasoning queryClient.js already documents for a
  // logged set. Without this, a trainer who adds a client and immediately opens their roster sees
  // it as though the client were not there -- offlineCacheWarm already cached the answer from
  // before this person existed, and nothing about the screen looks wrong.
  //
  // Against the REAL cache, not a spy on invalidateQueries -- a spy passes just as happily on a key
  // nothing observes.
  it('invalidates the roster, which is account-shared and derives from people as well as sets', async () => {
    queryClient.setQueryData(queryKeys.roster(undefined), []);
    queryClient.setQueryData(queryKeys.subscription(), {}); // Plan's client count, too
    render(<AddPersonModal onClose={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(addPerson).toHaveBeenCalledWith('Sam', 'terracotta'));
    expect(queryClient.getQueryState(queryKeys.roster(undefined)).isInvalidated).toBe(true);
    expect(queryClient.getQueryState(queryKeys.subscription()).isInvalidated).toBe(true);
  });
});

// On a plan with member logins: an optional email turns the add into an add-and-invite.
describe('AddPersonModal with a login offered', () => {
  let refreshPeople;
  let selectPerson;

  beforeEach(() => {
    vi.clearAllMocks();
    addPerson.mockResolvedValue({ id: 5 });
    addAndInviteLogin.mockResolvedValue({});
    refreshPeople = vi.fn().mockResolvedValue();
    selectPerson = vi.fn();
    useAuth.mockReturnValue({ refreshPeople });
    useAppState.mockReturnValue({ selectPerson });
  });

  it('adds a plain person when the email is left empty', async () => {
    render(<AddPersonModal sheet="add-person-profile" onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Leo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(addPerson).toHaveBeenCalledWith('Leo', 'terracotta'));
    expect(addAndInviteLogin).not.toHaveBeenCalled();
  });

  // ⚠️ BOTH FIELDS IN ONE REQUEST. As two calls a refused invitation would leave the person behind,
  // so a trainer fixing a typo'd address accumulates an orphan roster entry -- and a billable client
  // seat -- per attempt, with no undo on this side.
  it('sends the name and the address together when an email is given', async () => {
    const onAdded = vi.fn();
    const onClose = vi.fn();
    render(<AddPersonModal sheet="add-person-profile" onAdded={onAdded} onClose={onClose} />);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByPlaceholderText('Email (optional)'), { target: { value: ' dana@example.com ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add and send invite' }));

    await waitFor(() => expect(addAndInviteLogin).toHaveBeenCalledWith('Dana', 'dana@example.com', 'terracotta'));
    expect(addPerson).not.toHaveBeenCalled();
    // Somebody else is being set up to sign in on their own device: the app stays on whoever it was.
    expect(selectPerson).not.toHaveBeenCalled();
    expect(onAdded).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  // A toast is behind the sheet and gone in seconds.
  it('says under the address why it was refused, and catches half an address itself', async () => {
    addAndInviteLogin.mockRejectedValue(Object.assign(new Error("Somebody here already uses that email. Each person needs their own."), { status: 409 }));
    render(<AddPersonModal sheet="add-person-profile" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Dana' } });
    const email = screen.getByPlaceholderText('Email (optional)');
    fireEvent.change(email, { target: { value: 'dana@' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add and send invite' }));
    expect(email).toHaveAccessibleDescription(/Check your email address/);
    expect(addAndInviteLogin).not.toHaveBeenCalled();

    fireEvent.change(email, { target: { value: 'dana@example.com' } });
    expect(email).not.toHaveAccessibleDescription();
    fireEvent.click(screen.getByRole('button', { name: 'Add and send invite' }));
    await waitFor(() => expect(email).toHaveAccessibleDescription(/already uses that email/));
    expect(showToast).not.toHaveBeenCalled();
  });

  // The same promise the Profile screen, the invitation email and the privacy policy carry.
  it('says what the email is for, and the password promise once there is one', () => {
    render(<AddPersonModal sheet="add-person-profile" onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Riley' } });
    expect(screen.getByText('So Riley can sign in on their own device.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Email (optional)'), { target: { value: 'riley@example.com' } });
    expect(screen.getByText(/never see or set their password/)).toBeInTheDocument();
  });
});

// A trainer filled the form in, then read the limit in a toast behind the dialog (Duet, 2026-12-25).
describe('AddPersonModal on a full plan', () => {
  const people = [{ id: 1, name: 'Riley' }, { id: 2, name: 'Casey' }];
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    useAppState.mockReturnValue({ selectPerson: vi.fn() });
    useAuth.mockReturnValue({ refreshPeople: vi.fn(), people, account: { plan: 'PRO', vocab: 'COACHING' } });
  });

  it('says the places are taken before the form is filled in', () => {
    queryClient.setQueryData(queryKeys.subscription(), { plan: 'PRO', clientSeats: 1 });
    renderInRouter(<AddPersonModal onClose={vi.fn()} />);
    expect(screen.getByText(/Your plan covers 1 .*all 1 places are taken/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Name')).not.toBeInTheDocument();
  });

  it('shows the form while there is a place left', () => {
    queryClient.setQueryData(queryKeys.subscription(), { plan: 'PRO', clientSeats: 5 });
    renderInRouter(<AddPersonModal onClose={vi.fn()} />);
    expect(screen.getByPlaceholderText('Name')).toBeInTheDocument();
  });

  it("shows the server's refusal in place of the form, not as a toast", async () => {
    queryClient.setQueryData(queryKeys.subscription(), { plan: 'PRO', clientSeats: 5 });
    addPerson.mockRejectedValue(Object.assign(new Error('Your plan covers 5 clients. Move up a plan to add more.'), { status: 403 }));
    renderInRouter(<AddPersonModal onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/Your plan covers 5 clients/)).toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
  });
});

// Nate, 2026-12-30: "when you click the add a new person pill at the top, it should show its name, color, and then
// email address field greyed out and 'unlock with plus'".
describe('AddPersonModal on Free', () => {
  const selectPerson = vi.fn();
  const lock = () => screen.queryByRole('link', { name: 'Email Unlock with Plus' });
  function renderFree(props = {}, account = { plan: 'FREE' }) {
    useAuth.mockReturnValue({ refreshPeople: vi.fn().mockResolvedValue(), account });
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={['/app/log']}>
        <AddPersonModal sheet="add-person-bar" onClose={onClose} {...props} />
        <Whereabouts />
      </MemoryRouter>,
    );
    return onClose;
  }
  beforeEach(() => {
    vi.clearAllMocks();
    running.now = false;
    addPerson.mockResolvedValue({ id: 5 });
    useAppState.mockReturnValue({ selectPerson });
  });

  it('shows the email resting behind the lock, and what it is for', () => {
    renderFree();
    expect(lock()).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Email/ })).not.toBeInTheDocument();
    expect(screen.getByText('So they can sign in on their own device.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Riley' } });
    expect(screen.getByText('So Riley can sign in on their own device.')).toBeInTheDocument();
  });

  it('adds somebody exactly as before, lock or no lock', async () => {
    const onClose = renderFree();
    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Riley' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(addPerson).toHaveBeenCalledWith('Riley', 'terracotta');
    expect(selectPerson).toHaveBeenCalledWith(5);
  });

  it('leads to the plan with logins first, and takes the name and color along', () => {
    const onClose = renderFree();
    fireEvent.change(screen.getByPlaceholderText('Name'), { target: { value: 'Riley' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change color' }));
    fireEvent.click(screen.getByRole('button', { name: 'Olive' }));
    fireEvent.click(lock());
    expect(onClose).toHaveBeenCalled();
    expect(JSON.parse(screen.getByTestId('whereabouts').textContent)).toEqual({
      pathname: '/app/billing',
      state: {
        feature: 'logins',
        from: { path: '/app/log', reopen: { sheet: 'add-person-bar', name: 'Riley', color: 'olive' } },
      },
    });
  });

  it('opens with what was typed when they come back, on the email once Plus has it', () => {
    renderFree({ left: { sheet: 'add-person-bar', name: 'Riley', color: 'olive' } }, { plan: 'PLUS' });
    expect(screen.getByPlaceholderText('Name')).toHaveValue('Riley');
    expect(screen.getByText('Olive')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Email (optional)')).toHaveFocus();
    expect(lock()).not.toBeInTheDocument();
  });

  it('is the plain sheet while anyone is working out', () => {
    running.now = true;
    renderFree();
    expect(screen.queryByText(/Plus/)).not.toBeInTheDocument();
    expect(screen.queryByText('Email')).not.toBeInTheDocument();
  });

  // The end-of-workout card's "add a person": no email, and no offer there.
  it.each([['FREE'], ['PLUS']])('asks only for a name and a color at the end of a workout (%s)', (plan) => {
    renderFree({ sheet: undefined }, { plan });
    expect(screen.queryByText(/Plus/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Email (optional)')).not.toBeInTheDocument();
  });

  // A snapshot from before plans, or a tier newer than this build: never sell Plus to somebody who may have it.
  it.each([[undefined], ['TEAM']])('shows no lock when the plan is %s', (plan) => {
    renderFree({}, { plan });
    expect(lock()).not.toBeInTheDocument();
  });
});
