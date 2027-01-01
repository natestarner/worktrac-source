import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ResetPasswordPage from './ResetPasswordPage';
import { useAuth } from '../context/AuthContext';
import { availableSignInProviders } from '../lib/native';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../lib/native', () => ({ availableSignInProviders: vi.fn(() => []) }));

function renderWithEmail(email = 'alex@example.com') {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/reset-password', state: email ? { email } : undefined }]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/forgot-password" element={<div>Forgot password page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ResetPasswordPage', () => {
  let resetPassword;
  let resendResetCode;

  beforeEach(() => {
    vi.clearAllMocks();
    resetPassword = vi.fn().mockResolvedValue();
    resendResetCode = vi.fn().mockResolvedValue();
    useAuth.mockReturnValue({ resetPassword, resendResetCode });
  });

  it('redirects to /forgot-password when no email is in location state (e.g. after a page reload)', () => {
    renderWithEmail(null);
    expect(screen.getByText('Forgot password page')).toBeInTheDocument();
  });

  it('shows inline errors and does not call the API for a short code or short password', async () => {
    renderWithEmail();

    fireEvent.change(screen.getByLabelText('Reset code'), { target: { value: '123' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(await screen.findByText('Enter the 6-digit code.')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters.')).toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('resets with a valid code and password, then navigates to /login with a success message', async () => {
    renderWithEmail('alex@example.com');

    fireEvent.change(screen.getByLabelText('Reset code'), { target: { value: '123456' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'newpassword456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    await waitFor(() =>
      expect(resetPassword).toHaveBeenCalledWith({ email: 'alex@example.com', code: '123456', password: 'newpassword456' }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/login', {
      state: { message: "Password reset. Sign in with your new password." },
    });
  });

  it('shows the server error message (e.g. expired/locked/wrong code) without navigating', async () => {
    resetPassword.mockRejectedValue(new Error('This code has expired -- request a new one'));
    renderWithEmail();

    fireEvent.change(screen.getByLabelText('Reset code'), { target: { value: '123456' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'newpassword456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(await screen.findByText('This code has expired -- request a new one')).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  // The first code left a moment ago, as on the sign-up code page: "Resend code" looked ready and was then refused.
  it('counts down from the start, sends a new code once it is over, and never says whether there is an account', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderWithEmail('alex@example.com');
      expect(screen.getByRole('button', { name: 'Send a new code in 1:00' })).toBeDisabled();
      act(() => vi.advanceTimersByTime(60_000));
      fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));

      await waitFor(() => expect(resendResetCode).toHaveBeenCalledWith({ email: 'alex@example.com' }));
      expect(await screen.findByRole('button', { name: 'Send a new code in 1:00' })).toBeDisabled();
      expect(screen.getByText('If an account exists for alex@example.com, a new code is on its way.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // The one hint that works on a new device: an Apple "Hide My Email" account is under a relay
  // address, so the email typed here matches nothing and no code will come.
  describe('"No code?" for an Apple or Google account', () => {
    it('names the providers this build offers and points at Sign in', () => {
      availableSignInProviders.mockReturnValue(['apple', 'google']);
      renderWithEmail();
      expect(screen.getByTestId('reset-no-code-provider-hint')).toHaveTextContent(
        'No code? If you signed up with Apple or Google, your account has no password to reset: tap Continue with Apple or Google on the Sign in screen instead.',
      );
      expect(screen.getByRole('link', { name: 'Sign in screen' })).toHaveAttribute('href', '/login');
    });

    it('is not shown where no provider is offered', () => {
      availableSignInProviders.mockReturnValue([]);
      renderWithEmail();
      expect(screen.queryByTestId('reset-no-code-provider-hint')).not.toBeInTheDocument();
    });
  });
});
