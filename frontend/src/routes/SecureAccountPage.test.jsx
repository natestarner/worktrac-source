import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SecureAccountPage from './SecureAccountPage';
import { previewSecureAccount, secureAccount } from '../api/emailChange';
import { ApiError } from '../api/client';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ status: 'unauthenticated' }) }));
vi.mock('../api/emailChange', () => ({
  previewSecureAccount: vi.fn(),
  secureAccount: vi.fn(),
}));

function renderAt(search = '?c=12&t=tok') {
  return render(
    <MemoryRouter initialEntries={[`/secure-account${search}`]}>
      <SecureAccountPage />
    </MemoryRouter>,
  );
}

function fill(password = 'a-new-password', confirm = password) {
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: confirm } });
}

describe('SecureAccountPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    previewSecureAccount.mockResolvedValue({ email: 'old@example.com' });
    secureAccount.mockResolvedValue(null);
  });

  it('names the address it will put back before asking for anything', async () => {
    renderAt();
    expect(await screen.findByText('old@example.com')).toBeInTheDocument();
    expect(previewSecureAccount).toHaveBeenCalledWith({ changeId: 12, token: 'tok' });
  });

  it('secures with a new password and sends them to sign in, signed in as nobody', async () => {
    renderAt();
    await screen.findByText('old@example.com');
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Secure my account' }));

    await waitFor(() => expect(secureAccount).toHaveBeenCalledWith({
      changeId: 12, token: 'tok', newPassword: 'a-new-password',
    }));
    expect(mockNavigate).toHaveBeenCalledWith('/login', {
      state: { message: expect.stringContaining('Sign in as old@example.com') },
    });
  });

  it('catches mismatched passwords before sending anything', async () => {
    renderAt();
    await screen.findByText('old@example.com');
    fill('a-new-password', 'something-else');
    fireEvent.click(screen.getByRole('button', { name: 'Secure my account' }));

    expect(await screen.findByText('Those don’t match.')).toBeInTheDocument();
    expect(secureAccount).not.toHaveBeenCalled();
  });

  it('says plainly when the link no longer works', async () => {
    previewSecureAccount.mockRejectedValue(new ApiError(403, 'This link no longer works. If someone else changed your Huddle email, contact support@huddle.fitness.'));
    renderAt();

    expect(await screen.findByRole('alert')).toHaveTextContent('This link no longer works');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  /**
   * ⚠️ A link we could not CHECK is not a link we know to be dead. Telling somebody who has just lost
   * their login that their only way back is gone, because of a cold start, is the worst wording
   * this page could have (resilience.md, the register's /join row).
   */
  it("a link it couldn't check says it couldn't reach Huddle, never that the link is dead, and retries", async () => {
    previewSecureAccount.mockRejectedValueOnce(new ApiError(undefined, 'network'));
    renderAt();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t reach Huddle');
    expect(alert).not.toHaveTextContent('no longer works');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('old@example.com')).toBeInTheDocument();
  });

  it('a link missing half its address never calls the server', () => {
    renderAt('?c=12');
    expect(screen.getByRole('alert')).toHaveTextContent('missing part of its address');
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login');
    expect(previewSecureAccount).not.toHaveBeenCalled();
  });
});
