import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConnectPage from './ConnectPage';
import { useAuth } from '../context/AuthContext';
import { approveAiConnectRequest, denyAiConnectRequest, lookupAiConnectRequest } from '../api/aiConnect';
import { takeAfterSignIn } from '../lib/afterSignIn';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../context/UIContext', () => ({ useUI: () => ({ showToast: vi.fn() }) }));
vi.mock('../api/aiConnect', () => ({
  lookupAiConnectRequest: vi.fn(),
  approveAiConnectRequest: vi.fn(),
  denyAiConnectRequest: vi.fn(),
}));

const KEY = 'abcDEF123_-xyz';

const DETAILS = {
  appName: 'Claude',
  appKind: 'claude',
  callbackHost: 'claude.ai',
  householdName: 'The Starners',
  included: true,
  sharesOthers: true,
  people: [
    { id: 1, name: 'Nate', you: true },
    { id: 2, name: 'Leo', you: false },
  ],
};

function LoginProbe() {
  const location = useLocation();
  return <div>Login screen: {location.state?.message}</div>;
}

function renderAt(search = `?request=${KEY}`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/connect${search}`]}>
        <Routes>
          <Route path="/connect" element={<ConnectPage />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ConnectPage', () => {
  const assign = vi.fn();
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    useAuth.mockReturnValue({ status: 'authenticated' });
    lookupAiConnectRequest.mockResolvedValue(DETAILS);
    Object.defineProperty(window, 'location', { value: { ...originalLocation, assign }, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
  });

  it('sends a signed-out person to sign in, and back here afterwards', () => {
    useAuth.mockReturnValue({ status: 'unauthenticated' });
    renderAt();
    expect(screen.getByText(/Login screen: Sign in to Huddle/)).toBeInTheDocument();
    expect(takeAfterSignIn()).toBe(`/connect?request=${KEY}`);
  });

  it('never remembers anything but a /connect path', () => {
    // The helper is the open-redirect guard; a crafted key does not get through it.
    useAuth.mockReturnValue({ status: 'unauthenticated' });
    renderAt('?request=..%2F..%2Fevil');
    expect(takeAfterSignIn()).toBe('/app/log');
  });

  it('ticks only "you" to start, and approves exactly who was chosen', async () => {
    approveAiConnectRequest.mockResolvedValue({ redirectUrl: 'https://claude.ai/api/mcp/auth_callback?code=c' });
    renderAt();
    const nate = await screen.findByRole('checkbox', { name: /Nate/ });
    const leo = screen.getByRole('checkbox', { name: /Leo/ });
    expect(nate).toBeChecked();
    expect(leo).not.toBeChecked();

    fireEvent.click(leo);
    fireEvent.click(screen.getByRole('checkbox', { name: "I’m 18 or older" }));
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=c'));
    expect(approveAiConnectRequest).toHaveBeenCalledWith(KEY, [1, 2], expect.any(String), true);
  });

  it('keeps Allow off until the person says they are 18 or older', async () => {
    renderAt();
    const adult = await screen.findByRole('checkbox', { name: "I’m 18 or older" });
    const allow = screen.getByRole('button', { name: 'Allow' });
    expect(adult).not.toBeChecked();
    expect(allow).toBeDisabled();
    fireEvent.click(adult);
    expect(allow).toBeEnabled();
    fireEvent.click(adult);
    expect(allow).toBeDisabled();
  });

  it('sends the person back with a refusal on Cancel', async () => {
    denyAiConnectRequest.mockResolvedValue({ redirectUrl: 'https://claude.ai/api/mcp/auth_callback?error=access_denied' });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(expect.stringContaining('access_denied')));
    expect(approveAiConnectRequest).not.toHaveBeenCalled();
  });

  it('offers no Allow to a household without Plus', async () => {
    lookupAiConnectRequest.mockResolvedValue({ ...DETAILS, included: false });
    renderAt();
    expect(await screen.findByText('AI connections are part of Huddle Plus.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
  });

  // A request we could not CHECK is not an expired one: saying so would send somebody back to start
  // over for a request that is still good (the same rule as /join's preview).
  it('says Huddle could not be reached, not that the request expired, when the lookup cannot connect', async () => {
    lookupAiConnectRequest.mockRejectedValue(new TypeError('Failed to fetch'));
    renderAt();
    // The page retries an unreachable lookup twice on its own before saying so.
    expect(await screen.findByText(/Couldn't reach Huddle/, {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the server\'s answer for an expired request', async () => {
    lookupAiConnectRequest.mockRejectedValue(
      Object.assign(new Error('This connection request has expired or was already used.'), { status: 404 }),
    );
    renderAt();
    expect(await screen.findByText(/expired or was already used/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
  // The consent screen people trust: both marks linked, who is signed in, what the app can and
  // can't do. The app's mark comes from the server's appKind, never its self-chosen name.
  it("shows Huddle and the app's marks, who is signed in, and what the app can and can't do", async () => {
    useAuth.mockReturnValue({ status: 'authenticated', user: { email: 'nate@example.com' } });
    const { container } = renderAt();
    expect(await screen.findByRole('heading', { name: 'Connect Claude to Huddle' })).toBeInTheDocument();
    // The marks read in the heading's order: Claude, then Huddle.
    const marks = [...container.querySelectorAll('.ai-link-pair .ai-app-tile')].map((tile) => tile.dataset.kind);
    expect(marks).toEqual(['claude', 'huddle']);
    expect(screen.getByText('Signed in as nate@example.com · The Starners')).toBeInTheDocument();
    expect(screen.getByText('Claude will be able to')).toBeInTheDocument();
    expect(screen.getByText('Log, change or delete anything')).toBeInTheDocument();
    expect(screen.getByText(/Afterwards you’ll go back to claude.ai/)).toBeInTheDocument();
  });

  it("never draws Claude's mark for an app on this computer that calls itself Claude", async () => {
    lookupAiConnectRequest.mockResolvedValue({ ...DETAILS, appName: 'Claude (on this computer)', appKind: 'local' });
    const { container } = renderAt();
    await screen.findByRole('heading', { name: 'Connect Claude (on this computer) to Huddle' });
    expect(container.querySelector('.ai-app-tile[data-kind="local"]')).not.toBeNull();
    expect(container.querySelector('.ai-app-tile[data-kind="claude"]')).toBeNull();
  });
});
