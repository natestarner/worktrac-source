import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AiConnectionsSection from './AiConnectionsSection';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { disconnectAiConnection, listAiConnections } from '../../api/aiConnect';
import { queryKeys } from '../../api/queryKeys';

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
      <MemoryRouter>
        <AiConnectionsSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AiConnectionsSection', () => {
  let openConfirm;

  beforeEach(() => {
    vi.clearAllMocks();
    openConfirm = vi.fn();
    useUI.mockReturnValue({ showToast: vi.fn(), openConfirm });
    useAuth.mockReturnValue({ client: { aiConnections: true }, account: { plan: 'PLUS' } });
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
  // Before anything is connected the section still says what is AVAILABLE, with each app's mark.
  it('lists Claude, ChatGPT and Grok as available before anything is connected', async () => {
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 0, yours: [], household: [], includingYou: [],
    });
    const { container } = renderSection();
    const rows = await screen.findAllByTestId('ai-available-app');
    expect(rows.map((r) => r.textContent)).toEqual([
      'ClaudeNot connectedSet up',
      'ChatGPTNot connectedSet up',
      'GrokNot connectedSet up',
    ]);
    expect(container.querySelector('.ai-app-tile[data-kind="claude"]')).not.toBeNull();
    expect(container.querySelector('.ai-app-tile[data-kind="chatgpt"]')).not.toBeNull();
    expect(container.querySelector('.ai-app-tile[data-kind="grok"]')).not.toBeNull();
  });

  // After: the connected app's row is the connection (with its mark and a Connected status), and
  // the app not yet connected keeps its "Set up" row.
  it('shows a connected app as connected, beside the one still available', async () => {
    const { container } = renderSection();
    const connected = await screen.findByTestId('ai-connection');
    expect(connected).toHaveTextContent('Connected');
    expect(connected.querySelector('.ai-app-tile[data-kind="claude"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Set up Claude' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set up ChatGPT' })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-testid="ai-available-app"]')).toHaveLength(2);
  });

  it("opens an app's steps with the address to paste, and copies it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const showToast = vi.fn();
    useUI.mockReturnValue({ showToast, openConfirm });
    renderSection();
    const setUp = await screen.findByRole('button', { name: 'Set up ChatGPT' });
    expect(screen.queryByText('https://api.huddle.fitness/mcp')).not.toBeInTheDocument();
    fireEvent.click(setUp);
    expect(setUp).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('https://api.huddle.fitness/mcp')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://api.huddle.fitness/mcp'));
    expect(showToast).toHaveBeenCalledWith('Address copied');
    delete navigator.clipboard;
  });

  // Until Huddle is in their directories, who CAN add it by address differs by app: Claude on any
  // plan (Free gets one custom connector), ChatGPT only in a browser and only on a paid plan.
  it('says ChatGPT needs a browser and a paid plan', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up ChatGPT' }));
    const chatgpt = document.getElementById('ai-setup-chatgpt');
    expect(chatgpt).toHaveTextContent('On chatgpt.com in a browser, open Plugins');
    expect(chatgpt).toHaveTextContent("ChatGPT's phone app can't add one yet");
    expect(chatgpt).toHaveTextContent('need a paid ChatGPT plan');
  });

  // Grok has no directory: it is always added by address, on grok.com.
  it('says where Grok keeps its connectors', async () => {
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 0, yours: [], household: [], includingYou: [],
    });
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up Grok' }));
    const grok = document.getElementById('ai-setup-grok');
    expect(grok).toHaveTextContent('On grok.com in a browser, open Connectors, choose New Connector, then Custom');
    expect(grok).toHaveTextContent('pick whose training Grok can read');
    expect(grok).toHaveTextContent("it then works in Grok's phone app too");
    expect(grok).toHaveTextContent('a team admin adds it first');
  });

  // A Grok connection is listed as Grok, with its own mark, and Grok's "Set up" row goes.
  it('shows a Grok connection under its own mark', async () => {
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 1, household: [], includingYou: [],
      yours: [{
        id: 9, appName: 'Grok', appKind: 'grok', connectedBy: 'Nate', people: [{ id: 1, name: 'Nate' }],
        lastUsedAt: null, callsToday: 1, callsThisMonth: 1,
      }],
    });
    const { container } = renderSection();
    const connected = await screen.findByTestId('ai-connection');
    expect(connected).toHaveTextContent('Grok');
    expect(connected.querySelector('.ai-app-tile[data-kind="grok"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Set up Grok' })).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-testid="ai-available-app"]')).toHaveLength(2);
  });

  it('says Claude takes Huddle on every plan, Free included', async () => {
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 0, yours: [], household: [], includingYou: [],
    });
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up Claude' }));
    const claude = document.getElementById('ai-setup-claude');
    expect(claude).toHaveTextContent('open Customize → Connectors');
    expect(claude).toHaveTextContent('including Free, which allows one custom connector');
  });

  // An app on the person's own computer names itself: it gets the laptop, never Claude's mark.
  it("draws a local app's own glyph, not Claude's", async () => {
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 0, household: [], includingYou: [],
      yours: [{ ...CLAUDE, id: 8, appName: 'Claude Code (on this computer)', appKind: 'local' }],
    });
    renderSection();
    const row = await screen.findByTestId('ai-connection');
    expect(row.querySelector('.ai-app-tile[data-kind="local"]')).not.toBeNull();
    expect(row.querySelector('.ai-app-tile[data-kind="claude"]')).toBeNull();
    // Claude itself is still offered: a local client is not the hosted app.
    expect(screen.getByRole('button', { name: 'Set up Claude' })).toBeInTheDocument();
  });

  it('on Free, names Plus instead of offering steps that end at the Plus page', async () => {
    useAuth.mockReturnValue({ client: { aiConnections: true }, account: { plan: 'FREE' } });
    listAiConnections.mockResolvedValue({
      enabled: true, dailyLimit: 300, householdCallsToday: 0, yours: [], household: [], includingYou: [],
    });
    renderSection();
    expect(await screen.findAllByText('Included with Plus')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /Set up/ })).not.toBeInTheDocument();
    expect(screen.getByText(/part of Plus/)).toBeInTheDocument();
  });
  // A connection is made in ANOTHER app, and the person comes straight back here. A list held from
  // before (fetched a moment ago, or restored from disk) must not stand as "Not connected" for the
  // app's usual 60s.
  it('re-asks on mount instead of trusting a list fetched before the connection was made', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    client.setQueryData(queryKeys.aiConnections(), {
      enabled: true, dailyLimit: 300, householdCallsToday: 0, yours: [], household: [], includingYou: [],
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AiConnectionsSection />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Reads: Nate, Leo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up Claude' })).not.toBeInTheDocument();
  });
});
