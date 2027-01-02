import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChangePasswordSection from './ChangePasswordSection';

const changeOwnPassword = vi.fn();
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ changeOwnPassword }) }));

const showToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));

vi.mock('../shared/OfflineDisabledWrap', () => ({ default: ({ children }) => children }));
vi.mock('../shared/Modal', () => ({
  default: ({ title, children }) => (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ),
}));
// Not loaded yet: every component renders exactly what it did before sign in with Apple/Google.
vi.mock('../../hooks/useSignInMethods', () => ({ useSignInMethods: () => ({ data: undefined }) }));

function openModal() {
  render(<ChangePasswordSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
}

function fill({ current = 'password123', next = 'a-brand-new-one', confirm = next } = {}) {
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: confirm } });
}

describe('ChangePasswordSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    changeOwnPassword.mockResolvedValue(undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  /**
   * ⚠️ The current password is the whole point of this screen, and the field being present is what
   * makes the promise on the Profile page true. Without it a borrowed unlocked phone is a permanent
   * account takeover: a live session proves a device, not a person.
   */
  it('asks for the current password, not just a new one', () => {
    openModal();

    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
  });

  it('sends both passwords and confirms it worked', async () => {
    openModal();
    fill();

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

    await waitFor(() =>
      expect(changeOwnPassword).toHaveBeenCalledWith({
        currentPassword: 'password123',
        newPassword: 'a-brand-new-one',
      }),
    );
    expect(showToast).toHaveBeenCalledWith('Password changed');
  });

  // A typo'd new password is a typing mistake, not an invalid request -- there is nothing for the
  // server to compare against, so this is the one check that belongs here.
  it('refuses to send when the two new passwords differ', async () => {
    openModal();
    fill({ next: 'a-brand-new-one', confirm: 'something-else' });

    expect(screen.getByText("Those don't match.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(changeOwnPassword).not.toHaveBeenCalled();
  });

  // A toast is behind the sheet and gone in seconds.
  it('says in the sheet why it was refused: a wrong current password under its own box', async () => {
    changeOwnPassword.mockRejectedValueOnce(Object.assign(new Error("That isn't your current password."), { status: 403 }));
    changeOwnPassword.mockRejectedValueOnce(Object.assign(new Error("Too many failed attempts. Try again in a few minutes."), { status: 423 }));
    openModal();
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That isn't your current password.");
    expect(screen.getByLabelText('Current password')).toHaveAccessibleDescription("That isn't your current password.");
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed attempts.');
    expect(screen.queryByText("That isn't your current password.")).not.toBeInTheDocument();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('says it needs a connection when the signal goes while the sheet is open', () => {
    openModal();
    fill();
    act(() => onlineManager.setOnline(false));
    expect(screen.getByText('Changing your password needs a connection.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change password' })).toHaveStyle({ opacity: 0.5 });
    act(() => onlineManager.setOnline(true));
  });

  it('refuses to send a new password shorter than the server would accept', async () => {
    openModal();
    fill({ next: 'short', confirm: 'short' });

    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(changeOwnPassword).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ Said BEFORE they commit. Being signed out of every other device is the part people are
   * surprised by, and the surprise costs them a re-login on each one. Telling them afterwards is
   * telling them once it is too late to decide.
   */
  it('warns that every other device will be signed out, before the change is made', () => {
    openModal();

    expect(screen.getByText(/other device signed in as you will be signed out/i)).toBeInTheDocument();
    expect(changeOwnPassword).not.toHaveBeenCalled();
  });
});
