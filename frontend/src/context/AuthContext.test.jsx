import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { confirmEmail as apiConfirmEmail, login as apiLogin, me as apiMe, register as apiRegister } from '../api/auth';
import { getAuthToken, setAuthToken, setUnauthorizedHandler } from '../api/client';
import { confirmEmailChange as apiConfirmEmailChange } from '../api/emailChange';
import { clearOutboxMutations, flushOutbox } from '../lib/queryClient';
import { __resetOutboxScopeForTests, setOutboxScope } from '../lib/outboxPersistence';
import { isOnboardingPending } from '../lib/onboardingPending';

vi.mock('../api/auth', () => ({
  login: vi.fn(),
  me: vi.fn(),
  register: vi.fn(),
  confirmEmail: vi.fn(),
  resendCode: vi.fn(),
}));
vi.mock('../api/emailChange', () => ({ confirmEmailChange: vi.fn() }));
vi.mock('../api/client', () => ({
  getAuthToken: vi.fn(() => null),
  setAuthToken: vi.fn(),
  setUnauthorizedHandler: vi.fn(),
}));
// Real queryClient singleton + resetQueryCache (safe under jsdom, no indexedDB needed for a query
// cache clear); only clearOutboxMutations/flushOutbox are spied on, to verify login()/confirmEmail()
// call them correctly without needing a real mutation cache round-trip (that's covered at the
// queryClient.js/outboxPersistence.js layer already).
vi.mock('../lib/queryClient', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, clearOutboxMutations: vi.fn(), flushOutbox: vi.fn() };
});

// register() only starts the pending registration (no account exists yet); confirmEmail() is
// what actually logs the user in, once the code checks out and the account gets created.
function Harness() {
  const { status, register, confirmEmail, login } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <button onClick={() => register({ email: 'alex@example.com', password: 'password123', personName: 'Alex' })}>
        register
      </button>
      <button onClick={() => confirmEmail({ email: 'alex@example.com', code: '123456' })}>confirm</button>
      <button onClick={() => login('alex@example.com', 'password123')}>login</button>
    </div>
  );
}

function renderHarness() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <Harness />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AuthContext register/confirmEmail split', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthToken.mockReturnValue(null);
    __resetOutboxScopeForTests();
    localStorage.clear();
  });

  afterEach(() => {
    __resetOutboxScopeForTests();
    localStorage.clear();
  });

  it('register starts the pending registration but does not store a token or authenticate', async () => {
    apiRegister.mockResolvedValue({ email: 'alex@example.com' });
    renderHarness();

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('register'));

    await waitFor(() =>
      expect(apiRegister).toHaveBeenCalledWith({
        email: 'alex@example.com',
        password: 'password123',
        personName: 'Alex',
      }),
    );
    expect(setAuthToken).not.toHaveBeenCalled();
    expect(apiMe).not.toHaveBeenCalled();
    expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
  });

  it('confirmEmail stores the token and authenticates the user', async () => {
    apiConfirmEmail.mockResolvedValue({ token: 'tok-123' });
    apiMe.mockResolvedValue({ user: { email: 'alex@example.com' }, account: { id: 1 }, people: [{ id: 1 }] });
    renderHarness();

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('confirm'));

    await waitFor(() =>
      expect(apiConfirmEmail).toHaveBeenCalledWith({ email: 'alex@example.com', code: '123456' }),
    );
    expect(setAuthToken).toHaveBeenCalledWith('tok-123');
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
  });

  // The welcome modal's whole trigger. confirmEmail is the only path where the account is
  // provably created in this same request -- see the comment on the call site.
  it('confirmEmail arms the welcome modal for the newly-created account', async () => {
    apiConfirmEmail.mockResolvedValue({ token: 'tok-123' });
    apiMe.mockResolvedValue({ user: { email: 'alex@example.com' }, account: { id: 1 }, people: [{ id: 1 }] });
    renderHarness();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('confirm'));

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(isOnboardingPending(1)).toBe(true);
  });
});

describe('AuthContext login outbox account adoption', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthToken.mockReturnValue(null);
    __resetOutboxScopeForTests();
    localStorage.clear();
    apiLogin.mockResolvedValue({ token: 'tok-456' });
    apiMe.mockResolvedValue({ user: { email: 'alex@example.com' }, account: { id: 5 }, people: [{ id: 1 }] });
  });

  afterEach(() => {
    __resetOutboxScopeForTests();
    localStorage.clear();
  });

  // login() runs on every ordinary sign-in an account will ever do, including years later, so
  // unlike confirmEmail it can never be the moment "this account was just created".
  it('an ordinary login does not arm the welcome modal', async () => {
    renderHarness();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('login'));

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(isOnboardingPending(5)).toBe(false);
  });

  it('the SAME account logging back in (e.g. after a 401) does not evict the live outbox', async () => {
    setOutboxScope({ accountId: 5, userId: 1 }); // this login already owns what's in the live mutation cache
    renderHarness();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('login'));

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(clearOutboxMutations).not.toHaveBeenCalled();
    expect(flushOutbox).toHaveBeenCalled();
  });

  it('a DIFFERENT account logging in evicts whatever the prior account left in the live outbox', async () => {
    setOutboxScope({ accountId: 999, userId: 42 }); // another household's queued writes are still in memory
    renderHarness();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('login'));

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(clearOutboxMutations).toHaveBeenCalled();
  });

  it('a first-ever login (no prior pointer) does not evict anything', async () => {
    renderHarness();
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));

    fireEvent.click(screen.getByText('login'));

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
    expect(clearOutboxMutations).not.toHaveBeenCalled();
  });
});

/**
 * Confirming an email change bumps token_version server-side, so the token that made the request is
 * dead the moment it succeeds. The replacement in the response MUST be adopted, and /me re-read, or
 * the person is signed out as a direct result of succeeding (the same rule as changing a password).
 */
describe('AuthContext.confirmEmailChange', () => {
  function ChangeHarness() {
    const { status, user, login, confirmEmailChange } = useAuth();
    return (
      <div>
        <span data-testid="status">{status}</span>
        <span data-testid="email">{user?.email ?? ''}</span>
        <button onClick={() => login('alex@example.com', 'password123')}>login</button>
        <button onClick={() => confirmEmailChange({ code: '123456' })}>change</button>
      </div>
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    getAuthToken.mockReturnValue(null);
    __resetOutboxScopeForTests();
    localStorage.clear();
  });

  afterEach(() => {
    __resetOutboxScopeForTests();
    localStorage.clear();
  });

  it('adopts the replacement session and shows the new address', async () => {
    apiLogin.mockResolvedValue({ token: 'tok-old' });
    apiMe.mockResolvedValue({ user: { id: 3, email: 'alex@example.com' }, account: { id: 1 }, people: [{ id: 1 }] });
    render(
      <MemoryRouter>
        <AuthProvider>
          <ChangeHarness />
        </AuthProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));
    fireEvent.click(screen.getByText('login'));
    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('alex@example.com'));

    apiConfirmEmailChange.mockResolvedValue({ token: 'tok-new' });
    apiMe.mockResolvedValue({ user: { id: 3, email: 'alex.new@example.com' }, account: { id: 1 }, people: [{ id: 1 }] });
    fireEvent.click(screen.getByText('change'));

    await waitFor(() => expect(apiConfirmEmailChange).toHaveBeenCalledWith({ code: '123456' }));
    await waitFor(() => expect(setAuthToken).toHaveBeenLastCalledWith('tok-new'));
    await waitFor(() => expect(screen.getByTestId('email').textContent).toBe('alex.new@example.com'));
    expect(screen.getByTestId('status').textContent).toBe('authenticated');
  });
});

// A child whose login was taken away landed on Sign in with no word why.
it.each([
  ['a member', 'MEMBER', /^You were signed out\. Ask the person who runs your household/],
  ['the owner', 'OWNER', /^$/],
])('says why when %s is signed out by the server', async (_, accountRole, words) => {
  getAuthToken.mockReturnValue('tok');
  apiMe.mockResolvedValue({ user: { email: 'sam@example.com' }, account: { id: 1 }, people: [{ id: 1 }], membership: { accountRole } });
  const Where = () => <output data-testid="message">{useLocation().state?.message ?? ''}</output>;
  render(<MemoryRouter><AuthProvider><Harness /><Where /></AuthProvider></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('authenticated'));
  act(() => setUnauthorizedHandler.mock.calls.at(-1)[0]());
  await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('unauthenticated'));
  expect(screen.getByTestId('message').textContent).toMatch(words);
});
