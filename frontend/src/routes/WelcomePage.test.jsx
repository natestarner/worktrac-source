import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WelcomePage from './WelcomePage';
import { availableSignInProviders } from '../lib/native';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => mockNavigate }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ signInWithIdToken: vi.fn(), chooseAccount: vi.fn() }) }));
vi.mock('../context/UIContext', () => ({ useUI: () => ({ deferOnboarding: vi.fn() }) }));
vi.mock('../lib/native', async (importOriginal) => ({
  ...(await importOriginal()),
  availableSignInProviders: vi.fn(),
  googleUsesRenderedButton: () => false,
  prepareSignIn: () => Promise.resolve(),
}));

const renderPage = () => render(<MemoryRouter><WelcomePage /></MemoryRouter>);

describe('WelcomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    availableSignInProviders.mockReturnValue(['apple', 'google']);
  });

  it('offers Apple, Google and an email, and Sign in for someone who has an account', () => {
    renderPage();

    expect(screen.getByRole('button', { name: 'Continue with Apple' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with email' }));
    expect(mockNavigate).toHaveBeenCalledWith('/register', { state: { fromWelcome: true } });
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  // Never a dead end: a build with neither provider set up still has the email way in.
  it('still offers an email where neither provider is set up', () => {
    availableSignInProviders.mockReturnValue([]);
    renderPage();

    expect(screen.getByRole('button', { name: 'Continue with email' })).toBeInTheDocument();
  });
});
