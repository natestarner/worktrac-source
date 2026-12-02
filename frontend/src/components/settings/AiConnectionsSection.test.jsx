import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AiConnectionsSection from './AiConnectionsSection';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { disconnectAiConnection, listAiConnections } from '../../api/aiConnect';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../api/aiConnect', () => ({ listAiConnections: vi.fn(), disconnectAiConnection: vi.fn() }));
vi.mock('../../config', () => ({ getApiUrl: (path) => `https://api.huddle.fitness${path}` }));

const CLAUDE = {
  id: 7,
  appName: 'Claude',
  appKind: 'claude',
  connectedBy: 'Nate',
  yours: true,
  connectedAt: '2026-12-01T10:00:00Z',
  lastUsedAt: '2026-12-01T12:00:00Z',
  people: [{ id: 1, name: 'Nate' }, { id: 2, name: 'Leo' }],
  callsToday: 12,
  callsThisMonth: 40,
};

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AiConnectionsSection />
    </QueryClientProvider>,
  );
}

describe('AiConnectionsSection', () => {
  let openConfirm;

  beforeEach(() => {
    vi.clearAllMocks();
    openConfirm = vi.fn();
    useUI.mockReturnValue({ showToast: vi.fn(), openConfirm });
    useAuth.mockReturnValue({ client: { aiConnections: true } });
    listAiConnections.mockResolvedValue({
      enabled: true,
      dailyLimit: 300,
      householdCallsToday: 12,
      yours: [CLAUDE],
      household: [],
      includingYou: [],
    });
  });

  it('renders nothing while the connector is switched off', () => {
    useAuth.mockReturnValue({ client: { aiConnections: false } });
    const { container } = renderSection();
    expect(container).toBeEmptyDOMElement();
    expect(listAiConnections).not.toHaveBeenCalled();
  });

  it('shows each connection with whose training it reads and its usage', async () => {
    renderSection();
    expect(await screen.findByText('Reads: Nate, Leo')).toBeInTheDocument();
    expect(screen.getByText(/12 today · 40 this month/)).toBeInTheDocument();
    expect(screen.getByText(/This household today: 12 of 300 AI requests/)).toBeInTheDocument();
  });

  it('asks before disconnecting, then ends the connection', async () => {
    disconnectAiConnection.mockResolvedValue(undefined);
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
    expect(openConfirm).toHaveBeenCalledWith(expect.any(String), expect.any(Function),
      expect.objectContaining({ title: 'Disconnect Claude?' }));
    await openConfirm.mock.calls[0][1]();
    await waitFor(() => expect(disconnectAiConnection).toHaveBeenCalledWith(7));
  });

  it('tells a person when their workouts are in somebody else\'s AI app', async () => {
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 0, yours: [], household: [],
      includingYou: [{ id: 9, appName: 'Claude', connectedBy: 'Nate' }],
    });
    renderSection();
    expect(await screen.findByText("Your workouts are included in Nate's Claude.")).toBeInTheDocument();
  });

  // A failed live read must not read as "no AI apps": a household with connections would be told
  // it has none (resilience.md's register).
  it('says it needs a connection when the read fails, never "No AI apps connected"', async () => {
    listAiConnections.mockRejectedValue(new TypeError('Failed to fetch'));
    renderSection();
    expect(await screen.findByText('Connected AI apps need a connection to show.')).toBeInTheDocument();
    expect(screen.queryByText(/No AI apps connected/)).not.toBeInTheDocument();
  });
});
