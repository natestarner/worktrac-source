import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConfirmEmailPage from './ConfirmEmailPage';
import { SIGNING_IN_ESCAPE_MS, SIGNING_IN_MIN_MS } from '../components/auth/useSigningIn';
import { keepPendingSignUp } from '../lib/pendingSignUp';
import { ApiError, CANT_REACH } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../context/UIContext', () => ({ useUI: vi.fn() }));

function renderWithEmail(email = 'alex@example.com', extraState = {}) {
  return render(
    <MemoryRouter
      initialEntries={[
        { pathname: '/confirm-email', state: email ? { email, ...extraState } : undefined },
      ]}
    >
      <Routes>
        <Route path="/confirm-email" element={<ConfirmEmailPage />} />
        <Route path="/register" element={<div>Register page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ConfirmEmailPage', () => {
  let confirmEmail;
  let resendCode;
  let deferOnboarding;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    confirmEmail = vi.fn().mockResolvedValue();
    resendCode = vi.fn().mockResolvedValue();
    useAuth.mockReturnValue({ confirmEmail, resendCode });
    deferOnboarding = vi.fn();
    useUI.mockReturnValue({ deferOnboarding });
  });

  it('redirects to /register when no email is in location state (e.g. after a page reload)', () => {
    renderWithEmail(null);
    expect(screen.getByText('Register page')).toBeInTheDocument();
  });

  it('opens again after the app was closed, with the name and color that were picked', async () => {
    keepPendingSignUp({ email: 'alex@example.com', signUpKey: 'key-1', personName: 'Alex', color: 'violet' });
    renderWithEmail(null);
    expect(document.querySelector('[data-you-pill]')).toHaveTextContent('Alex');
    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });
    await waitFor(() => expect(confirmEmail).toHaveBeenCalledWith({
      email: 'alex@example.com', code: '123456', signUpKey: 'key-1', color: 'violet',
    }));
  });

  it('shows an inline error and does not call the API for a short code', async () => {
    renderWithEmail();

    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Enter the 6-digit code.')).toBeInTheDocument();
    expect(confirmEmail).not.toHaveBeenCalled();
  });

  // The sixth digit submits by itself, once, however the code arrived (typed, iOS's suggestion,
  // pasted); five do not. 1.5 test pass: nothing happened until Confirm was tapped.
  it('submits on the sixth digit, once, with no tap on Confirm', async () => {
    renderWithEmail('alex@example.com');
    const field = screen.getByLabelText('Verification code');

    fireEvent.change(field, { target: { value: '12345' } });
    expect(confirmEmail).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: '123456' } });
    await waitFor(() => expect(confirmEmail).toHaveBeenCalledWith({ email: 'alex@example.com', code: '123456' }));
    expect(confirmEmail).toHaveBeenCalledTimes(1);
  });

  it('sends back the key the sign-up form was given', async () => {
    renderWithEmail('alex@example.com', { signUpKey: 'key-1' });
    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });
    await waitFor(() => expect(confirmEmail).toHaveBeenCalledWith({
      email: 'alex@example.com', code: '123456', signUpKey: 'key-1',
    }));
  });

  it('has no placeholder that reads like a real code', () => {
    renderWithEmail();
    expect(screen.getByLabelText('Verification code')).not.toHaveAttribute('placeholder');
  });

  it('confirms a valid code and navigates to /app/log', async () => {
    renderWithEmail('alex@example.com');

    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });

    await waitFor(() => expect(confirmEmail).toHaveBeenCalledWith({ email: 'alex@example.com', code: '123456' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/app/log'));
    // An ordinary registration must NOT defer the welcome modal -- it is the whole first-run
    // experience, and suppressing it here would silently cost every non-Go-Plus household the tour.
    expect(deferOnboarding).not.toHaveBeenCalled();
  });

  // The marketing "Go Plus" path. Two things change and nothing else: where they land, and that the
  // first-run welcome modal waits until the billing decision resolves. A tour interrupting someone
  // who arrived intending to pay is the wrong order.
  it('lands a Go Plus registration on billing, with the welcome modal deferred', async () => {
    renderWithEmail('alex@example.com', { wantsPlan: 'PLUS' });

    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/app/billing?intent=plus'));
    expect(deferOnboarding).toHaveBeenCalled();
  });

  // The trainer half of the same path, from marketing/for-trainers.html's ?plan=pro CTAs. Both
  // paid plans want the identical two things, so this branches on "was a plan named at all" rather
  // than on which one -- the billing screen already carries a card for each. Asserted separately
  // anyway: PRO reaching this page at all is exactly what was broken upstream in RegisterPage, and
  // a test that only ever passes 'PLUS' would not have noticed.
  it('lands a Pro registration on billing too, with the welcome modal deferred', async () => {
    renderWithEmail('sam@example.com', { wantsPlan: 'PRO' });

    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/app/billing?intent=pro'));
    expect(deferOnboarding).toHaveBeenCalled();
  });

  // Deferring AFTER navigating would race the modal it exists to suppress: AppShell reads the gate
  // in an effect that runs as soon as the shell mounts.
  it('defers before navigating, not after', async () => {
    const order = [];
    deferOnboarding.mockImplementation(() => order.push('defer'));
    mockNavigate.mockImplementation(() => order.push('navigate'));
    renderWithEmail('alex@example.com', { wantsPlan: 'PLUS' });

    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });

    await waitFor(() => expect(order).toEqual(['defer', 'navigate']));
  });

  it('shows the server error message (e.g. expired/locked/wrong code) without navigating', async () => {
    confirmEmail.mockRejectedValue(new Error('This code has expired -- request a new one'));
    renderWithEmail();

    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });

    expect(await screen.findByText('This code has expired -- request a new one')).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  // Nate picked "The letter", 2026-12-31. The first code has just been sent, and the server refuses another for a minute.
  describe('a new code', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const pass = (seconds) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
    const again = () => screen.queryByRole('button', { name: 'Send a new code' });

    it('can be had a minute after the last one, counted by the clock', async () => {
      renderWithEmail();
      expect(screen.getByText('Send a new code in 1:00')).toBeInTheDocument();
      await pass(14);
      expect(screen.getByText('Send a new code in 0:46')).toBeInTheDocument();
      expect(again()).not.toBeInTheDocument();
      vi.setSystemTime(Date.now() + 40_000); // in Mail, where a phone stops the page's timers
      await pass(1);
      expect(screen.getByText('Send a new code in 0:05')).toBeInTheDocument();
      await pass(5);
      expect(again()).toBeInTheDocument();
    });

    it('is sent, empties the box, and says so for a moment', async () => {
      renderWithEmail();
      const field = screen.getByLabelText('Verification code');
      fireEvent.change(field, { target: { value: '123' } });
      await pass(60);
      let sent;
      resendCode.mockReturnValue(new Promise((resolve) => { sent = resolve; }));
      fireEvent.click(again());
      expect(screen.getByRole('button', { name: 'Sending a new code…' })).toBeDisabled();
      expect(resendCode).toHaveBeenCalledWith({ email: 'alex@example.com' });
      await act(async () => sent());
      expect(field).toHaveValue('');
      expect(screen.getByRole('status')).toHaveTextContent('New code sent. Use the newest one.');
      await pass(5);
      expect(screen.getByRole('status')).toHaveTextContent('');
      expect(screen.getByText('Send a new code in 0:55')).toBeInTheDocument();
    });
  });

  it('a refused code turns the boxes red, and the next digit starts a new one', async () => {
    confirmEmail.mockRejectedValue(new ApiError(401, 'Incorrect code'));
    renderWithEmail();
    const field = screen.getByLabelText('Verification code');
    fireEvent.change(field, { target: { value: '123456' } });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('That code isn’t right. Try the newest email.'));
    expect(field).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(field, { target: { value: '1234569' } });
    expect(field).toHaveValue('9');
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
  });

  it('not reaching Huddle is not the code’s fault', async () => {
    confirmEmail.mockRejectedValue(new ApiError(undefined, CANT_REACH));
    renderWithEmail();
    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(CANT_REACH));
    expect(screen.getByLabelText('Verification code')).not.toHaveAttribute('aria-invalid');
  });

  // Confirm creates the account AND signs in, so it gets the same full-screen overlay an Apple /
  // Google sign-up's "Create" does -- with the same minimum time on screen and the same way out.
  describe('the "Creating your account" overlay', () => {
    function deferred() {
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    }

    function submitCode() {
      fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } });
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('covers the screen in the same words as an Apple / Google sign-up', async () => {
      confirmEmail.mockReturnValue(new Promise(() => {}));
      renderWithEmail();
      submitCode();

      const overlay = await screen.findByTestId('signing-in-overlay');
      expect(overlay).toHaveTextContent('Creating your account…');
      expect(overlay.parentElement).toBe(document.body);
    });

    it('stays up for its minimum time even when the answer is instant, then lands', async () => {
      vi.useFakeTimers();
      renderWithEmail();
      submitCode();
      await act(async () => {});

      act(() => vi.advanceTimersByTime(SIGNING_IN_MIN_MS - 1));
      await act(async () => {});
      expect(screen.getByTestId('signing-in-overlay')).toBeInTheDocument();
      expect(mockNavigate).not.toHaveBeenCalled();

      await act(async () => { vi.advanceTimersByTime(1); });
      expect(mockNavigate).toHaveBeenCalledWith('/app/log');
    });

    it('a wrong code takes it down and shows the reason on the code screen', async () => {
      vi.useFakeTimers();
      confirmEmail.mockRejectedValue(new Error('That code is not right'));
      renderWithEmail();
      submitCode();
      await act(async () => {});
      expect(screen.getByTestId('signing-in-overlay')).toBeInTheDocument();

      await act(async () => { vi.advanceTimersByTime(SIGNING_IN_MIN_MS); });
      expect(screen.queryByTestId('signing-in-overlay')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('That code is not right');
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('"Start over" gives back a working screen, and a late success still goes into the app', async () => {
      vi.useFakeTimers();
      const request = deferred();
      confirmEmail.mockReturnValueOnce(request.promise);
      renderWithEmail();
      submitCode();
      await act(async () => {});

      act(() => vi.advanceTimersByTime(SIGNING_IN_ESCAPE_MS));
      fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
      expect(screen.queryByTestId('signing-in-overlay')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('taking longer than it should');
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();

      // The account was created and the session is live: the app is the only honest place to go.
      await act(async () => request.resolve());
      expect(mockNavigate).toHaveBeenCalledWith('/app/log');
    });

    it('a late failure after "Start over" changes nothing on screen', async () => {
      vi.useFakeTimers();
      const request = deferred();
      confirmEmail.mockReturnValueOnce(request.promise);
      renderWithEmail();
      submitCode();
      await act(async () => {});

      act(() => vi.advanceTimersByTime(SIGNING_IN_ESCAPE_MS));
      fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
      await act(async () => request.reject(new Error('Old failure')));
      await act(async () => { vi.advanceTimersByTime(SIGNING_IN_MIN_MS); });

      expect(screen.queryByText('Old failure')).not.toBeInTheDocument();
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });
});

// A mistyped address used to be a dead end: Confirm and Resend both act on the wrong email, and
// the App Store app has no browser Back button. "Change email" goes back to sign-up with
// what was typed (never the password), keeping the plan a marketing link named. Its name must not
// contain "Start over" -- the overlay's escape on this same screen is selected by that substring.
describe('ConfirmEmailPage — a different email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ confirmEmail: vi.fn(), resendCode: vi.fn() });
    useUI.mockReturnValue({ deferOnboarding: vi.fn() });
  });

  it('says where else the code might be', () => {
    renderWithEmail('alex@example.com');
    expect(screen.getByText('No email? Look in spam or junk.')).toBeInTheDocument();
  });

  it('goes back to sign-up with the name, household and email filled back in', () => {
    renderWithEmail('alx@example.com', { wantsPlan: null, personName: 'Alex', accountName: 'The Crew' });
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    expect(mockNavigate).toHaveBeenCalledWith('/register', {
      replace: true,
      state: { startOver: { email: 'alx@example.com', personName: 'Alex', accountName: 'The Crew' }, fromWelcome: false },
    });
  });

  it('goes back to the sign-up without Apple and Google when that is the one they came from', () => {
    renderWithEmail('alx@example.com', { wantsPlan: null, personName: 'Alex', accountName: '', fromWelcome: true });
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    expect(mockNavigate).toHaveBeenCalledWith('/register', expect.objectContaining({ state: expect.objectContaining({ fromWelcome: true }) }));
  });

  it('keeps the plan a marketing link named', () => {
    renderWithEmail('sam@example.com', { wantsPlan: 'PRO', personName: 'Sam', accountName: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    expect(mockNavigate).toHaveBeenCalledWith('/register?plan=pro', expect.objectContaining({ replace: true }));
  });
});
