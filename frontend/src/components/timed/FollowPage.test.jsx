import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FollowPage from './FollowPage';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { getRoutineGroup } from '../../api/routineGroups';
import { syncPushRegistration } from '../../lib/native';

// Where an invitation's link and Join land (phase 6): read the group, and if it is still going, join
// it as the person and open the player. Only a definitive 404 says it is not running.

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn() }));
let mockWritable = () => true;
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => ({ canWritePerson: (id) => mockWritable(id), selfPersonId: 8 }),
}));
vi.mock('../../api/routineGroups', () => ({ getRoutineGroup: vi.fn() }));
vi.mock('../../lib/native', async (importOriginal) => ({ ...(await importOriginal()), syncPushRegistration: vi.fn() }));

let play;
const selectPerson = vi.fn();

const view = (overrides = {}) => ({
  groupKey: 'g-1',
  routineName: 'Family Night',
  starterName: 'Dad',
  status: 'playing',
  endedAt: null,
  serverNow: new Date().toISOString(),
  state: '{}',
  members: [],
  ...overrides,
});

function mount(path = '/app/follow/g-1?person=9') {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/follow/:groupKey" element={<FollowPage />} />
          <Route path="/app/routines" element={<p>Routines</p>} />
          <Route path="/app/play" element={<p>Player</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockWritable = () => true;
  play = { ready: true, run: null, follow: vi.fn(() => 'joined'), openPlayer: vi.fn() };
  useTimedPlay.mockImplementation(() => play);
  useAuth.mockReturnValue({ people: [{ id: 8, name: 'Nate' }, { id: 9, name: 'Sam' }] });
  useAppState.mockReturnValue({ selectPerson });
});

describe('FollowPage', () => {
  it('joins a running routine as the invited person, and asks about push', async () => {
    getRoutineGroup.mockResolvedValue(view());
    mount();
    await waitFor(() => expect(play.follow).toHaveBeenCalledTimes(1));
    expect(play.follow.mock.calls[0][0]).toMatchObject({ personId: 9, view: expect.objectContaining({ groupKey: 'g-1' }) });
    expect(selectPerson).toHaveBeenCalledWith(9);
    expect(syncPushRegistration).toHaveBeenCalledWith({ ask: true });
  });

  it('follows as this login’s own person when the invited one is not theirs to log for', async () => {
    mockWritable = (id) => id === 8;
    getRoutineGroup.mockResolvedValue(view());
    mount();
    await waitFor(() => expect(play.follow).toHaveBeenCalled());
    expect(play.follow.mock.calls[0][0].personId).toBe(8);
  });

  it('says when it finished, and joins nothing', async () => {
    getRoutineGroup.mockResolvedValue(view({ status: 'review', endedAt: '2026-12-15T18:40:00Z' }));
    mount();
    expect(await screen.findByText('Family Night has finished')).toBeInTheDocument();
    expect(play.follow).not.toHaveBeenCalled();
  });

  it('a 404 says it is not running', async () => {
    getRoutineGroup.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    mount();
    expect(await screen.findByText('This routine isn’t running')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('a read that could not reach Huddle says so and offers Try again, never "not running"', async () => {
    getRoutineGroup.mockRejectedValue(new TypeError('Failed to fetch'));
    mount();
    expect(await screen.findByText('Couldn’t reach Huddle', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('This routine isn’t running')).toBeNull();
    getRoutineGroup.mockResolvedValue(view());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(play.follow).toHaveBeenCalled());
  });

  it('another routine on this phone has to finish first', async () => {
    play.run = { key: 'other', routineName: 'Legs', status: 'playing', people: [{ personId: 8, groupKey: null }] };
    getRoutineGroup.mockResolvedValue(view());
    mount();
    expect(await screen.findByText('You’re in another routine')).toBeInTheDocument();
    expect(play.follow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open Legs' }));
    expect(play.openPlayer).toHaveBeenCalled();
  });

  it('a run from a newer build asks for an update instead of spinning', async () => {
    play.follow = vi.fn(() => 'unreadable');
    getRoutineGroup.mockResolvedValue(view());
    mount();
    expect(await screen.findByText('Update Huddle to follow along')).toBeInTheDocument();
  });

  // "Back to the routine" from this group's own review, after Leave: when there is nothing to go
  // back to, the way out is that review, never Routines, which would leave it behind.
  it('back from its own review with the routine over, offers the review, not Routines', async () => {
    play.run = { key: 'mine', routineName: 'Family Night', status: 'review', group: { key: 'g-1', role: 'follower', left: true }, people: [] };
    getRoutineGroup.mockResolvedValue(view({ status: 'review', endedAt: '2026-12-15T18:40:00Z' }));
    mount();
    expect(await screen.findByText('Family Night has finished')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Go to Routines' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to your review' }));
    expect(screen.getByText('Player')).toBeInTheDocument();
  });

  it('back from its own review while the routine runs, rejoins it', async () => {
    play.run = { key: 'mine', routineName: 'Family Night', status: 'review', group: { key: 'g-1', role: 'follower', left: true }, people: [] };
    getRoutineGroup.mockResolvedValue(view());
    mount();
    await waitFor(() => expect(play.follow).toHaveBeenCalledTimes(1));
  });
});
