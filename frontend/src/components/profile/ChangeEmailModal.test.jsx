import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChangeEmailModal from './ChangeEmailModal';
import {
  cancelEmailChange,
  getPendingEmailChange,
  resendEmailChangeCode,
  startEmailChange,
} from '../../api/emailChange';

const confirmEmailChange = vi.fn();
let auth;
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));

vi.mock('../../api/emailChange', () => ({
  getPendingEmailChange: vi.fn(),
  startEmailChange: vi.fn(),
  resendEmailChangeCode: vi.fn(),
  cancelEmailChange: vi.fn(),
}));

const showToast = vi.fn();
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));
vi.mock('../shared/Modal', () => ({
  default: ({ title, children }) => (
    <div role="dialog" aria-label={title}>
      {children}
    </div>
  ),
}));

let methods;
vi.mock('../../hooks/useSignInMethods', () => ({ useSignInMethods: () => ({ data: methods }) }));
// Stands in for Apple / Google: one button per provider that hands back a token.
vi.mock('../auth/ProviderButtons', () => ({
  default: ({ only, onToken, disabled }) => (
    <>
      {only.map((p) => (
        <button key={p} type="button" disabled={disabled} onClick={() => onToken(p, { idToken: 'id-tok', nonce: 'n' })}>
          {`Confirm with ${p}`}
        </button>
      ))}
    </>
  ),
}));

const PENDING = {
  newEmail: 'new@example.com',
  codeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
};

function renderModal(props = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onChanged = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ChangeEmailModal onClose={onClose} onChanged={onChanged} {...props} />
    </QueryClientProvider>,
  );
  return { onClose, onChanged };
}

describe('ChangeEmailModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth = { user: { id: 7, email: 'old@example.com' }, isAdmin: false, confirmEmailChange };
    methods = undefined;
    getPendingEmailChange.mockResolvedValue(null);
    startEmailChange.mockResolvedValue(PENDING);
    confirmEmailChange.mockResolvedValue(undefined);
  });

  it('asks for the new address AND the current password: a session alone proves a device, not a person', async () => {
    renderModal();

    expect(await screen.findByLabelText('New email')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByText('old@example.com')).toBeInTheDocument();
  });

  it('sends the address and password, then asks for the code mailed to the new address', async () => {
    renderModal();
    fireEvent.change(await screen.findByLabelText('New email'), { target: { value: '  new@example.com ' } });
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));

    await waitFor(() => expect(startEmailChange).toHaveBeenCalledWith({
      newEmail: 'new@example.com',
      currentPassword: 'password123',
    }));
    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(screen.getByText('new@example.com')).toBeInTheDocument();
  });

  it('refuses its own address before asking the server', async () => {
    renderModal();
    fireEvent.change(await screen.findByLabelText('New email'), { target: { value: 'OLD@example.com' } });
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("That's already your email.");
    expect(startEmailChange).not.toHaveBeenCalled();
  });

  // Duet, 2026-12-18: "Enter your current password." stayed up after the address was retyped.
  // A toast is behind the sheet and gone in seconds.
  it('says under the box it is about why an address, a password or a code was refused', async () => {
    startEmailChange.mockRejectedValueOnce(Object.assign(new Error("That isn't your current password."), { status: 403 }));
    startEmailChange.mockRejectedValueOnce(Object.assign(new Error("That address is taken."), { status: 409 }));
    renderModal();
    fireEvent.change(await screen.findByLabelText('New email'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(screen.getByLabelText('Current password')).toHaveAccessibleDescription("That isn't your current password."));
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(screen.getByLabelText('New email')).toHaveAccessibleDescription('That address is taken.'));
    expect(screen.getByLabelText('Current password')).not.toHaveAccessibleDescription();

    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    confirmEmailChange.mockRejectedValueOnce(Object.assign(new Error("That code isn't right."), { status: 403 }));
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByLabelText('Code')).toHaveAccessibleDescription("That code isn't right."));
    expect(showToast).not.toHaveBeenCalled();
  });

  it('drops an old error as soon as either field is edited', async () => {
    renderModal();
    fireEvent.change(await screen.findByLabelText('New email'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your current password.');

    fireEvent.change(screen.getByLabelText('New email'), { target: { value: 'notanemail' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // (Submitting "notanemail" is the browser's to refuse, with its own bubble, as Duet saw.)
    fireEvent.change(screen.getByLabelText('New email'), { target: { value: 'OLD@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That's already your email.");
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'p' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a login with no password proves itself with the provider it signs in with', async () => {
    methods = { hasPassword: false, connected: [{ provider: 'apple' }] };
    renderModal();
    fireEvent.change(await screen.findByLabelText('New email'), { target: { value: 'new@example.com' } });

    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm with apple' }));

    await waitFor(() => expect(startEmailChange).toHaveBeenCalledWith({
      newEmail: 'new@example.com',
      reconfirmation: { provider: 'apple', idToken: 'id-tok', nonce: 'n' },
    }));
  });

  it('picks up a change already waiting for its code, so leaving for the mail app costs nothing', async () => {
    getPendingEmailChange.mockResolvedValue(PENDING);
    renderModal();

    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(screen.queryByLabelText('New email')).not.toBeInTheDocument();
  });

  it('confirms through AuthContext (which swaps in the replacement session) and reports the new address', async () => {
    getPendingEmailChange.mockResolvedValue(PENDING);
    const { onChanged } = renderModal();
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(confirmEmailChange).toHaveBeenCalledWith({ code: '123456' }));
    expect(onChanged).toHaveBeenCalledWith('new@example.com');
  });

  it('a short code is caught before it costs one of the five tries', async () => {
    getPendingEmailChange.mockResolvedValue(PENDING);
    renderModal();
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Enter the 6-digit code.')).toBeInTheDocument();
    expect(confirmEmailChange).not.toHaveBeenCalled();
  });

  it('holds Resend until the server says another code may go', async () => {
    getPendingEmailChange.mockResolvedValue(PENDING);
    renderModal();

    const resend = await screen.findByRole('button', { name: /Send a new code in \d:\d\d/ });
    expect(resend).toBeDisabled();
    expect(resendEmailChangeCode).not.toHaveBeenCalled();
  });

  it('"Use a different email" goes back to the address step', async () => {
    getPendingEmailChange.mockResolvedValue(PENDING);
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Use a different email' }));

    expect(await screen.findByLabelText('New email')).toBeInTheDocument();
  });

  it('Cancel change withdraws the request and closes', async () => {
    getPendingEmailChange.mockResolvedValue(PENDING);
    cancelEmailChange.mockResolvedValue(null);
    const { onClose } = renderModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel change' }));

    await waitFor(() => expect(cancelEmailChange).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it('warns an admin that admin access follows the address, and nobody else', async () => {
    renderModal();
    await screen.findByLabelText('New email');
    expect(screen.queryByText(/admin access/)).not.toBeInTheDocument();
  });

  it('shows an admin the warning', async () => {
    auth = { ...auth, isAdmin: true };
    renderModal();
    expect(await screen.findByText(/admin access because of its address/)).toBeInTheDocument();
  });

  it("tells a member the household's managers can see the address", async () => {
    renderModal({ isNotOwner: true });
    expect(await screen.findByText(/can see the address you sign in with/)).toBeInTheDocument();
  });
});
