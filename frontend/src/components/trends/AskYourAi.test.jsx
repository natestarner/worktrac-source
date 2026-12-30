import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AskYourAi from './AskYourAi';
import { listAiConnections } from '../../api/aiConnect';
import { useAuth } from '../../context/AuthContext';
import { renderWithQuery } from '../../test/queryWrapper';
import Whereabouts from '../../test/Whereabouts';

const running = vi.hoisted(() => ({ now: false }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../api/aiConnect', () => ({ listAiConnections: vi.fn() }));
vi.mock('../../hooks/useWorkoutRunning', () => ({ useWorkoutRunning: () => running.now }));

const NONE = { yours: [], household: [], includingYou: [] };
const OWNER = { accountRole: 'OWNER' };
const people = [{ id: 1, name: 'Nate', isPrimary: true }, { id: 2, name: 'Sam', isPrimary: false }];

function renderCard({ plan = 'FREE', membership = OWNER, client = { aiConnections: true }, ...props } = {}) {
  useAuth.mockReturnValue({ account: { plan }, membership, client, people });
  const onLeave = vi.fn();
  const view = renderWithQuery(
    <MemoryRouter initialEntries={['/app/trends']}>
      <AskYourAi personId={1} exercise="Bench Press" onLeave={onLeave} {...props} />
      <Whereabouts />
    </MemoryRouter>,
  );
  return { ...view, onLeave };
}
const card = () => screen.queryByRole('region', { name: 'Use Claude, ChatGPT or Grok?' });
const whereabouts = () => JSON.parse(screen.getByTestId('whereabouts').textContent);
// Long enough for the answer to have drawn the card, had it been going to.
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  running.now = false;
  listAiConnections.mockResolvedValue(NONE);
});

describe('AskYourAi', () => {
  it('offers it on Free behind the lock, with a question about their own training', async () => {
    const { onLeave } = renderCard();
    expect(await screen.findByText(/How is my Bench Press coming along\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Set up Unlock with Plus' }));
    // Trends keeps its place, and an upgrade goes on to setting it up.
    expect(onLeave).toHaveBeenCalled();
    expect(whereabouts()).toMatchObject({ pathname: '/app/billing', state: { feature: 'ai', after: '/app/settings/ai' } });
  });

  it('has a real button on a plan that includes it', async () => {
    renderCard({ plan: 'PLUS' });
    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
    expect(whereabouts().pathname).toBe('/app/settings/ai');
    expect(screen.queryByText(/Unlock with Plus/)).not.toBeInTheDocument();
  });

  it('goes for good when it is closed', async () => {
    const { unmount } = renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Hide this card' }));
    expect(card()).not.toBeInTheDocument();
    unmount();
    renderCard({ plan: 'PLUS' });
    await settled();
    expect(card()).not.toBeInTheDocument();
  });

  it('is not shown once an app is connected', async () => {
    listAiConnections.mockResolvedValue({ ...NONE, yours: [{ id: 9, appKind: 'claude' }] });
    renderCard({ plan: 'PLUS' });
    await waitFor(() => expect(listAiConnections).toHaveBeenCalled());
    await settled();
    expect(card()).not.toBeInTheDocument();
  });

  // An adult's own decision, on a phone the family shares; and nothing is sold during a workout.
  it.each([
    ['on somebody else’s Trends', { personId: 2 }],
    ['to a member', { plan: 'PLUS', membership: { accountRole: 'MEMBER' } }],
    ['with no exercise to ask about', { exercise: undefined }],
    ['while the connector is off', { client: {} }],
    ['during a workout', {}, true],
  ])('is not shown %s', async (_, props, workout = false) => {
    running.now = workout;
    renderCard(props);
    await settled();
    expect(card()).not.toBeInTheDocument();
    expect(listAiConnections).not.toHaveBeenCalled();
  });

  it('says nothing until the server has said nothing is connected', async () => {
    listAiConnections.mockRejectedValue(new Error('offline'));
    renderCard();
    await settled();
    expect(card()).not.toBeInTheDocument();
  });
});
