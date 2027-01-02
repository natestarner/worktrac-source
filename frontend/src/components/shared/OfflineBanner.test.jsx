import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { END_WORKOUT_MUTATION_KEY, LOG_SET_MUTATION_KEY, dispatchDurableWrite } from '../../lib/queryClient';
import { useAuth } from '../../context/AuthContext';
import { useExercises } from '../../hooks/useExercises';
import { logLiveSet } from '../../api/sets';
import { isOfflinePinned, pinOffline, __resetOfflineModeForTests } from '../../lib/offlineMode';
import { probeReachability } from '../../lib/reachabilityProbe';
import { JUST_SYNCED_MS } from '../../hooks/useJustSynced';
import OfflineBanner from './OfflineBanner';
import ConfirmDialog from './ConfirmDialog';
import { UIProvider } from '../../context/UIContext';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('../../api/sets', () => ({
  logLiveSet: vi.fn(),
  logSetIntoSession: vi.fn(),
  editSet: vi.fn(),
  deleteSet: vi.fn(),
}));
vi.mock('../../api/exercises', () => ({
  addExercise: vi.fn(),
  favoriteExercise: vi.fn(),
  unfavoriteExercise: vi.fn(),
}));
vi.mock('../../api/notes', () => ({ saveLiveExerciseNote: vi.fn(), saveSessionExerciseNote: vi.fn() }));
vi.mock('../../api/sessions', () => ({ endWorkout: vi.fn() }));
vi.mock('../../lib/reachabilityProbe', () => ({ probeReachability: vi.fn() }));

function dispatchLogSet(client, variables) {
  const observer = new MutationObserver(client, {
    ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
    mutationKey: LOG_SET_MUTATION_KEY,
  });
  observer.mutate(variables).catch(() => {});
  return observer;
}

// The banner's outbox modal now owns two destructive actions, both routed through UIContext's one
// confirm dialog -- so these need the real provider AND the dialog mounted beside the banner, the
// same pairing AppShell gives them in the app.
function renderBanner() {
  return renderWithQuery(
    <UIProvider>
      <OfflineBanner />
      <ConfirmDialog />
    </UIProvider>,
  );
}

// Wrapped in a QueryClientProvider because the banner now reads the durable outbox count. With no
// queued writes, the count is 0, so the online/offline visibility behavior is unchanged.
describe('OfflineBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }] });
    logLiveSet.mockResolvedValue({ isPR: false, best: null, session: { id: 1 }, set: { id: 1 } });
  });

  afterEach(() => onlineManager.setOnline(true));

  it('renders nothing while online with an empty outbox', () => {
    onlineManager.setOnline(true);
    renderBanner();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the reassuring offline message while offline', () => {
    onlineManager.setOnline(false);
    renderBanner();
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i);
    expect(screen.getByRole('status')).toHaveTextContent(/^Offline ?Saved on this device$/);
  });

  it('appears and clears as connectivity flips', () => {
    onlineManager.setOnline(true);
    renderBanner();
    expect(screen.queryByRole('status')).toBeNull();

    act(() => onlineManager.setOnline(false));
    expect(screen.getByRole('status')).toBeInTheDocument();

    act(() => onlineManager.setOnline(true));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('makes the queued-changes count a clickable summary of what is actually queued', async () => {
    onlineManager.setOnline(false);
    const { queryClient } = renderBanner();
    act(() => {
      dispatchLogSet(queryClient, {
        mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
        idempotencyKey: 'a', clientLoggedAt: 't', tempId: 'temp-a',
      });
    });

    const countButton = await screen.findByRole('button', { name: '1 change waiting to sync' });
    expect(countButton).toBeInTheDocument();

    fireEvent.click(countButton);

    expect(await screen.findByText('Waiting to sync (1)')).toBeInTheDocument();
    expect(screen.getByText('Nate, Bench Press', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('logged 135 lb × 5')).toBeInTheDocument();
  });

  // The escape hatch, end to end -- the modal is presentational, so this is the only place the
  // wiring (confirm -> takeBackEverything) is actually exercised.
  describe('clearing the sync list', () => {
    async function openOutboxWithOneQueuedSet() {
      onlineManager.setOnline(false);
      const rendered = renderBanner();
      act(() => {
        dispatchLogSet(rendered.queryClient, {
          mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
          idempotencyKey: 'clr', clientLoggedAt: 't', tempId: 'temp-clr',
        });
      });
      fireEvent.click(await screen.findByRole('button', { name: '1 change waiting to sync' }));
      await screen.findByText('Waiting to sync (1)');
      return rendered;
    }

    // Destructive, so it must never fire on the tap. It also closes the modal first: ConfirmDialog
    // is itself a Modal with a focus trap, and stacking two has no coherent answer for Escape.
    it('asks before discarding anything, and discards nothing until confirmed', async () => {
      const { queryClient } = await openOutboxWithOneQueuedSet();

      fireEvent.click(screen.getByRole('button', { name: 'Clear all queued changes' }));

      expect(await screen.findByRole('heading', { name: 'Discard 1 unsynced change?' })).toBeInTheDocument();
      expect(screen.getByText("It won't be sent, and it can't be recovered.")).toBeInTheDocument();
      expect(queryClient.getMutationCache().getAll()).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(1));
      expect(await screen.findByRole('button', { name: '1 change waiting to sync' })).toBeInTheDocument();
    });

    it('empties the outbox once confirmed, and the banner goes with it', async () => {
      const { queryClient } = await openOutboxWithOneQueuedSet();

      fireEvent.click(screen.getByRole('button', { name: 'Clear all queued changes' }));
      await screen.findByRole('heading', { name: 'Discard 1 unsynced change?' });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      });

      await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
      await waitFor(() => expect(screen.queryByRole('button', { name: /waiting to sync/ })).not.toBeInTheDocument());
    });

    it('keeps the end of a workout when the rest is cleared, and says so', async () => {
      const { queryClient } = await openOutboxWithOneQueuedSet();
      act(() => {
        dispatchDurableWrite(queryClient, END_WORKOUT_MUTATION_KEY, { personId: 7, endedAt: '2026-12-30T12:00:00Z' });
      });
      fireEvent.click(screen.getByRole('button', { name: 'Clear all queued changes' }));
      expect(await screen.findByRole('heading', { name: 'Discard 1 unsynced change?' })).toBeInTheDocument();
      expect(screen.getByText("It won't be sent, and it can't be recovered. A workout you ended stays ended.")).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      });
      await waitFor(() => expect(queryClient.getMutationCache().getAll().map((m) => m.options.mutationKey[0])).toEqual(['endWorkout']));
    });

    it('discards just the one item from its own row', async () => {
      const { queryClient } = await openOutboxWithOneQueuedSet();

      fireEvent.click(screen.getByRole('button', { name: 'Discard Bench Press logged 135 lb × 5' }));
      expect(await screen.findByRole('heading', { name: 'Discard this change?' })).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      });

      await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
    });
  });

  // Success used to be communicated only by the banner vanishing. These four cover the one thing
  // that must be true of a confirmation: it appears exactly when the claim is true.
  describe('"All caught up" when the outbox drains', () => {
    it('confirms the drain, then withdraws itself', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      onlineManager.setOnline(false);
      const { queryClient } = renderBanner();
      act(() => {
        dispatchLogSet(queryClient, {
          mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
          idempotencyKey: 'drain', clientLoggedAt: 't', tempId: 'temp-drain',
        });
      });
      await screen.findByRole('button', { name: '1 change waiting to sync' });

      await act(async () => {
        onlineManager.setOnline(true);
      });

      expect(await screen.findByText('All caught up')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /waiting to sync/ })).not.toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(JUST_SYNCED_MS + 50);
      });
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
      vi.useRealTimers();
    });

    // The ordinary boot. Nothing drained, so claiming a sync would be inventing one.
    it('says nothing on a mount that simply finds an empty outbox', () => {
      onlineManager.setOnline(true);
      renderBanner();
      expect(screen.queryByText('All caught up')).not.toBeInTheDocument();
    });

    // Merely reconnecting is not evidence anything synced.
    it('says nothing when connectivity flips with nothing queued', () => {
      onlineManager.setOnline(false);
      renderBanner();
      act(() => onlineManager.setOnline(true));
      expect(screen.queryByText('All caught up')).not.toBeInTheDocument();
    });

    // Queued writes are PAUSED offline and cannot succeed, so a drop to zero while offline means
    // they were discarded -- the opposite of caught up.
    it('says nothing when the outbox empties while still offline', async () => {
      onlineManager.setOnline(false);
      const { queryClient } = renderBanner();
      act(() => {
        dispatchLogSet(queryClient, {
          mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
          idempotencyKey: 'discarded', clientLoggedAt: 't', tempId: 'temp-discarded',
        });
      });
      await screen.findByRole('button', { name: '1 change waiting to sync' });

      // What logout does to the outbox, without tearing down the whole session.
      act(() => queryClient.getMutationCache().clear());

      await waitFor(() => expect(screen.queryByRole('button', { name: /waiting to sync/ })).not.toBeInTheDocument());
      expect(screen.queryByText('All caught up')).not.toBeInTheDocument();
    });
  });

  // One line in every state: the short words are what a phone has room for, and the count keeps its whole
  // name for a screen reader.
  it('shows the count in short, and names it in full', async () => {
    onlineManager.setOnline(false);
    const { queryClient } = renderBanner();
    act(() => {
      dispatchLogSet(queryClient, {
        mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
        idempotencyKey: 'run', clientLoggedAt: 't', tempId: 'temp-run',
      });
    });

    const count = await screen.findByRole('button', { name: '1 change waiting to sync' });
    expect(count).toHaveTextContent(/^1 waiting$/);
    expect(screen.getByRole('status')).not.toHaveTextContent('Saved on this device');

    // The longer sentence is in the list it opens.
    fireEvent.click(count);
    expect(await screen.findByText(/send by themselves once you.re back online/)).toBeInTheDocument();
  });

  it('closes the outbox detail modal from its Done button', async () => {
    onlineManager.setOnline(false);
    const { queryClient } = renderBanner();
    act(() => {
      dispatchLogSet(queryClient, {
        mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
        idempotencyKey: 'b', clientLoggedAt: 't', tempId: 'temp-b',
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: '1 change waiting to sync' }));
    expect(await screen.findByText(/Waiting to sync/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/Waiting to sync/)).not.toBeInTheDocument();
  });
});

describe('OfflineBanner "Go back online" button (manually pinned offline)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
    useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }] });
    pinOffline();
  });

  afterEach(() => {
    __resetOfflineModeForTests();
    onlineManager.setOnline(true);
  });

  it('does not show the button for plain (non-pinned) hard-offline', () => {
    __resetOfflineModeForTests();
    onlineManager.setOnline(false);
    renderBanner();
    expect(screen.queryByRole('button', { name: 'Go back online' })).not.toBeInTheDocument();
  });

  // Duet loop 5 (round 2 follow-up): the background heartbeat's "reachable" is a line in this banner,
  // beside its button, never a second prompt -- and it never unpins by itself.
  it('says the connection is back once the heartbeat reaches the server, and stays pinned', async () => {
    vi.useFakeTimers();
    try {
      probeReachability.mockResolvedValue(false);
      renderBanner();
      expect(screen.queryByText('Signal’s back')).not.toBeInTheDocument();

      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(screen.queryByText('Signal’s back')).not.toBeInTheDocument();

      probeReachability.mockResolvedValue(true);
      await act(() => vi.advanceTimersByTimeAsync(10000));
      expect(screen.getByText('Signal’s back')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Go back online' })).toBeInTheDocument();
      expect(isOfflinePinned()).toBe(true);
      expect(screen.getAllByRole('status')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves offline mode once the probe confirms the server is reachable', async () => {
    probeReachability.mockResolvedValue(true);
    renderBanner();

    fireEvent.click(screen.getByRole('button', { name: 'Go back online' }));

    await waitFor(() => expect(isOfflinePinned()).toBe(false));
    expect(screen.queryByText('Still no signal')).not.toBeInTheDocument();
  });

  it('stays offline and explains why when the probe fails', async () => {
    probeReachability.mockResolvedValue(false);
    renderBanner();

    fireEvent.click(screen.getByRole('button', { name: 'Go back online' }));

    expect(await screen.findByText('Still no signal')).toBeInTheDocument();
    expect(isOfflinePinned()).toBe(true);
  });

  it('does not lose the queued outbox count if the probe fails and offline mode is kept', async () => {
    probeReachability.mockResolvedValue(false);
    const { queryClient } = renderBanner();
    act(() => {
      dispatchLogSet(queryClient, {
        mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb',
        idempotencyKey: 'stay-offline', clientLoggedAt: 't', tempId: 'temp-c',
      });
    });
    await screen.findByRole('button', { name: '1 change waiting to sync' });

    fireEvent.click(screen.getByRole('button', { name: 'Go back online' }));
    await screen.findByText('Still no signal');

    expect(screen.getByRole('button', { name: '1 change waiting to sync' })).toBeInTheDocument();
  });

  it('says the signal is back when it returns after a check that failed', async () => {
    vi.useFakeTimers();
    try {
      probeReachability.mockResolvedValue(false);
      renderBanner();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Go back online' }));
      });
      expect(screen.getByText('Still no signal')).toBeInTheDocument();

      probeReachability.mockResolvedValue(true);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(screen.getByText('Signal’s back')).toBeInTheDocument();
      expect(screen.queryByText('Still no signal')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

it('says a change couldn’t be saved, not that it is syncing, when the server will never take it', async () => {
  useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }] });
  useExercises.mockReturnValue({ exercises: [{ id: 1, name: 'Bench Press' }] });
  onlineManager.setOnline(true);
  logLiveSet.mockRejectedValue(Object.assign(new Error('We couldn’t find that workout.'), { status: 404 }));
  const { queryClient } = renderBanner();
  await act(async () => {
    dispatchLogSet(queryClient, { mode: 'live', personId: 7, exerciseId: 1, weight: 135, reps: 5, unit: 'lb', idempotencyKey: 'k', clientLoggedAt: 't', tempId: 'temp-d' });
  });
  fireEvent.click(await screen.findByRole('button', { name: '1 couldn’t be saved' }));
  expect(screen.queryByText(/Syncing/)).not.toBeInTheDocument();
  expect(screen.getByText(/These can’t be sent/)).toBeInTheDocument();
});
