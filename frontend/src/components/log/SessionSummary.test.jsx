import { MutationObserver, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { LOG_SET_MUTATION_KEY } from '../../lib/queryClient';
import { useUI } from '../../context/UIContext';
import { listSessionSets, deleteSet, logLiveSet } from '../../api/sets';
import { getHistoryWindow } from '../../api/sessions';
import SessionSummary from './SessionSummary';
import { buildHistoryPrFlags } from '../../utils/historyPrFlags';

const access = vi.hoisted(() => ({ canWritePerson: () => true }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => access }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../api/sessions', async (original) => ({ ...(await original()), getHistoryWindow: vi.fn() }));
vi.mock('../../api/sets', () => ({
  listSessionSets: vi.fn(),
  deleteSet: vi.fn(),
  logLiveSet: vi.fn(),
  logSetIntoSession: vi.fn(),
  editSet: vi.fn(),
}));

function dispatchLogSet(client, tempId) {
  const observer = new MutationObserver(client, {
    ...client.getMutationDefaults(LOG_SET_MUTATION_KEY),
    mutationKey: LOG_SET_MUTATION_KEY,
  });
  observer
    .mutate({
      mode: 'live', personId: 7, sessionId: 101, exerciseId: 1, unit: 'lb', weight: 135, reps: 5,
      tempId, idempotencyKey: `idem-${tempId}`, clientLoggedAt: 't',
    })
    .catch(() => {});
}

describe('SessionSummary', () => {
  const onSelectExercise = vi.fn();
  const onChanged = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useUI.mockReturnValue({ openConfirm: (_msg, onConfirm) => onConfirm() });
    listSessionSets.mockResolvedValue([]);
    deleteSet.mockResolvedValue();
    onlineManager.setOnline(true);
    access.canWritePerson = () => true;
  });

  afterEach(() => onlineManager.setOnline(true));

  // Moved to before the last 90 days, the page said "Nothing logged in this workout yet" where the sets had just been.
  it('says what Free shows for a past workout from before it, and not for a recent one', async () => {
    const day = (ago) => new Date(Date.now() - ago * 24 * 60 * 60 * 1000).toISOString();
    getHistoryWindow.mockResolvedValue({ windowStart: day(90), hiddenSessions: 1 });
    const { unmount } = renderWithQuery(<SessionSummary entries={[]} past startedAt={day(120)} sessionId={101} personId={7} />);
    expect(await screen.findByText('Free shows the last 90 days. This workout is saved.')).toBeInTheDocument();
    unmount();
    renderWithQuery(<SessionSummary entries={[]} past startedAt={day(3)} sessionId={101} personId={7} />);
    await waitFor(() => expect(getHistoryWindow).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/^Nothing logged in this workout yet/)).toBeInTheDocument();
  });

  it('renders each entry with its exercise name and sets', () => {
    const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    expect(screen.getByText('Bench Press')).toBeInTheDocument();
    expect(screen.getByText('135lb×5')).toBeInTheDocument();
  });

  // A member looking at someone else's workout got a live pencil and trash; the server refused the delete
  // and it stayed in their queue (regression, 2026-12-26).
  it('offers no Edit or Remove on a workout this login may only look at', () => {
    access.canWritePerson = (id) => id !== 7;
    const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} personId={7} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );
    expect(screen.getByText('135lb×5')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  // "Remove X from this session?" read like it un-files an exercise, while handleRemove DELETES
  // every set logged for it in this workout. It was the only confirm in the app whose wording
  // understated what it does -- and it is also the only one that destroys more than one thing.
  it('warns that removing an entry deletes the sets, and counts them', () => {
    const messages = [];
    const titles = [];
    const labels = [];
    useUI.mockReturnValue({ openConfirm: (msg, _fn, opts) => { messages.push(msg); titles.push(opts?.title); labels.push(opts?.confirmLabel); } });
    const entries = [
      {
        exerciseId: 1,
        exerciseName: 'Bench Press',
        sets: [
          { id: 55, weight: 135, reps: 5, unit: 'lb' },
          { id: 56, weight: 145, reps: 5, unit: 'lb' },
        ],
      },
    ];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(titles[0]).toBe('Remove Bench Press?');
    expect(labels[0]).toBe('Remove');
    // Every row's buttons are "Edit" and "Remove"; what they are for is read after.
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAccessibleDescription('Bench Press');
    expect(messages[0]).toBe('The 2 sets you logged for it in this workout will be deleted.');
  });

  it('singularises the warning for a single set', () => {
    const messages = [];
    useUI.mockReturnValue({ openConfirm: (msg) => messages.push(msg) });
    const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(messages[0]).toBe('The 1 set you logged for it in this workout will be deleted.');
  });

  it('removing a fully-synced entry deletes each of its sets, via the durable DELETE_SET write', async () => {
    listSessionSets.mockResolvedValue([{ id: 55 }, { id: 56 }]);
    const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} personId={7} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    // Still reaches the same api call -- it just routes through the outbox now, so a connection
    // drop mid-remove retries instead of losing the delete.
    await waitFor(() => expect(deleteSet).toHaveBeenCalledWith(55));
    expect(deleteSet).toHaveBeenCalledWith(56);
    expect(onChanged).toHaveBeenCalled();
  });

  // Regression: SessionSummary was first wired up WITHOUT LogTab passing personId. The deletes
  // still fired, so every assertion above stayed green -- but DELETE_SET's onSettled
  // (reconcileSetChange) invalidates history/prs/summary/trends BY personId, so it invalidated
  // `undefined`, nothing refetched, and the removed exercise sat on screen forever looking like
  // the delete had failed. A silently-undefined prop that breaks only the invalidation is exactly
  // the kind of thing the network assertions above cannot see.
  it('carries the personId on each delete so the reconcile invalidates the right caches', async () => {
    listSessionSets.mockResolvedValue([{ id: 55 }]);
    const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
    const { queryClient } = renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} personId={7} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(deleteSet).toHaveBeenCalledWith(55));
    const deleteVars = queryClient
      .getMutationCache()
      .getAll()
      .filter((m) => m.options.mutationKey?.[0] === 'deleteSet')
      .map((m) => m.state.variables);

    expect(deleteVars).toHaveLength(1);
    expect(deleteVars[0]).toMatchObject({ setId: 55, personId: 7, exerciseId: 1, sessionId: 101 });
  });

  it('removing an entry that is only offline-logged (not yet synced) cancels its pending create, with no network calls', async () => {
    const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 'temp-a', weight: 135, reps: 5, unit: 'lb', optimistic: true }] }];
    const { queryClient } = renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={null} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    onlineManager.setOnline(false);
    dispatchLogSet(queryClient, 'temp-a');
    await waitFor(() =>
      expect(queryClient.getMutationCache().getAll().filter((m) => m.state.status === 'pending')).toHaveLength(1),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() =>
      expect(queryClient.getMutationCache().getAll().filter((m) => m.state.status === 'pending')).toHaveLength(0),
    );
    expect(listSessionSets).not.toHaveBeenCalled();
    expect(deleteSet).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
  });

  it('disables Remove offline for an entry with an already-synced set, but not for a purely offline-logged one', async () => {
    const entries = [
      { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] },
      { exerciseId: 2, exerciseName: 'Curl', sets: [{ id: 'temp-c', weight: 30, reps: 10, unit: 'lb', optimistic: true }] },
    ];
    const { queryClient } = renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    onlineManager.setOnline(false);
    dispatchLogSet(queryClient, 'temp-c');
    await waitFor(() =>
      expect(queryClient.getMutationCache().getAll().filter((m) => m.state.status === 'pending')).toHaveLength(1),
    );

    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    expect(removeButtons[0]).toBeDisabled();
    expect(removeButtons[1]).not.toBeDisabled();
  });

  it('removing a mixed entry (one synced set, one still offline-logged) both cancels the pending create AND removes the synced set (while online -- see the offline-disable test above for the offline case)', async () => {
    listSessionSets.mockResolvedValue([{ id: 55 }]);
    const entries = [
      {
        exerciseId: 1,
        exerciseName: 'Bench Press',
        sets: [
          { id: 55, weight: 135, reps: 5, unit: 'lb' },
          { id: 'temp-b', weight: 140, reps: 3, unit: 'lb', optimistic: true },
        ],
      },
    ];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(deleteSet).toHaveBeenCalledWith(55));
    expect(onChanged).toHaveBeenCalled();
  });

  // THE BUG, as lower's trace caught it: Remove tapped just after logging. The entry's latest set is
  // still in flight (an optimistic row), and its earlier set has synced but history has not
  // refetched, so the row does not list it at all -- the confirm read "The 1 set" for two logged.
  // Remove used to cancel the in-flight create (which landed anyway) and, seeing no synced set in
  // the row, never enumerated the server's rows. Both sets survived.
  // docs/incidents/2026-09-23-remove-mid-save-deleted-nothing.md
  describe('removing mid-save', () => {
    const inFlightOnly = [
      { exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 'optimistic-b', weight: 135, reps: 5, unit: 'lb', optimistic: true }] },
    ];

    async function landFirstSetAndHoldSecond(queryClient) {
      logLiveSet.mockResolvedValueOnce({ isPR: false, best: null, session: { id: 101, startedAt: 't' }, set: { id: 55 } });
      let land;
      logLiveSet.mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
      dispatchLogSet(queryClient, 'optimistic-a');
      await waitFor(() => expect(queryClient.getMutationCache().getAll()[0].state.status).toBe('success'));
      dispatchLogSet(queryClient, 'optimistic-b');
      await waitFor(() => expect(logLiveSet).toHaveBeenCalledTimes(2));
      return (setId) => land({ isPR: false, best: null, session: { id: 101, startedAt: 't' }, set: { id: setId } });
    }

    it('deletes the synced set the row does not show yet, and the in-flight one once it lands', async () => {
      listSessionSets.mockResolvedValue([{ id: 55 }]);
      const { queryClient } = renderWithQuery(
        <SessionSummary entries={inFlightOnly} loading={false} sessionId={101} personId={7} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
      );
      const land = await landFirstSetAndHoldSecond(queryClient);

      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

      // Both deletes queue behind the in-flight create -- one serial outbox scope -- so nothing is
      // sent until it lands, and then the tempId-targeted delete resolves to the id it landed with.
      await waitFor(() => expect(listSessionSets).toHaveBeenCalledWith(101, 1));
      expect(deleteSet).not.toHaveBeenCalled();

      land(56);

      await waitFor(() => expect(deleteSet).toHaveBeenCalledWith(56));
      await waitFor(() => expect(deleteSet).toHaveBeenCalledWith(55));
    });

    // The offline wrap asks the same question Remove does, so the button is disabled offline exactly
    // when Remove would need the network to enumerate those rows.
    it('disables Remove offline while a synced set is missing from the row', async () => {
      const summary = () => (
        <SessionSummary entries={inFlightOnly} loading={false} sessionId={101} personId={7} onSelectExercise={onSelectExercise} onChanged={onChanged} />
      );
      const { queryClient, rerender } = renderWithQuery(summary());
      await landFirstSetAndHoldSecond(queryClient);
      // LogTab re-renders this leaf on every mutation-cache change (useSessionEntries subscribes);
      // standing alone it has to be re-rendered by hand.
      rerender(<QueryClientProvider client={queryClient}>{summary()}</QueryClientProvider>);
      onlineManager.setOnline(false);

      await waitFor(() => expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled());
    });
  });

  // ============================================================================================
  // Record badges — the same marks, from the same fold, as History
  // ============================================================================================
  //
  // These rows ARE entry rows: same shape as History's, same SetPillRow, same PrBadge. Before
  // this they carried no record marks at all, so a record set mid-workout appeared nowhere until
  // the workout was over and you opened another tab.
  describe('record badges', () => {
    // Built through the real fold rather than hand-written marks, so this cannot pass against a
    // shape the production caller never produces.
    function flagsFor(liveEntries, history = []) {
      return buildHistoryPrFlags(history, {
        liveSession: { id: 101, startedAt: '2026-09-20T10:00:00Z', entries: liveEntries },
      });
    }

    it('badges a set that took a record, naming which one, exactly as History does', () => {
      const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
      renderWithQuery(
        <SessionSummary
          entries={entries}
          prFlags={flagsFor(entries)}
          loading={false}
          sessionId={101}
          onSelectExercise={onSelectExercise}
          onChanged={onChanged}
        />,
      );

      // First-ever set, so it takes both set-level records.
      expect(screen.getByTitle('Personal record: top weight, est. 1rm')).toBeInTheDocument();
    });

    it('draws a clock on a longest-time record in the session list', () => {
      const entries = [
        {
          exerciseId: 2,
          exerciseName: 'Plank',
          sets: [{ id: 7, weight: 0, reps: 0, durationSeconds: 60, unit: 'lb' }],
        },
      ];
      renderWithQuery(
        <SessionSummary
          entries={entries}
          prFlags={flagsFor(entries)}
          loading={false}
          sessionId={101}
          onSelectExercise={onSelectExercise}
          onChanged={onChanged}
        />,
      );

      const pill = screen.getByTitle('Personal record: longest time');
      expect(pill.querySelector('[data-glyph="longestTime"]')).toBeInTheDocument();
    });

    it('leaves a set that beat nothing unbadged', () => {
      const history = [
        {
          id: 1,
          startedAt: '2026-07-01T12:00:00Z',
          entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ weight: 225, reps: 8, unit: 'lb' }] }],
        },
      ];
      const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
      renderWithQuery(
        <SessionSummary
          entries={entries}
          prFlags={flagsFor(entries, history)}
          loading={false}
          sessionId={101}
          onSelectExercise={onSelectExercise}
          onChanged={onChanged}
        />,
      );

      expect(screen.queryByTitle(/^Personal record/)).not.toBeInTheDocument();
    });

    // A session total belongs to the whole entry, not to any one set -- so it badges the exercise
    // NAME, which is exactly where History puts it.
    // An earlier, smaller workout is what makes today's total a record: a first-ever workout of an
    // exercise is a baseline and takes no volume badge (the next test).
    const EARLIER_BENCH = [
      {
        id: 90,
        startedAt: '2026-09-13T10:00:00Z',
        entries: [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 9, weight: 100, reps: 5, unit: 'lb' }] }],
      },
    ];

    it('badges the exercise name, not a set, for a session-volume record', () => {
      const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
      renderWithQuery(
        <SessionSummary
          entries={entries}
          prFlags={flagsFor(entries, EARLIER_BENCH)}
          loading={false}
          sessionId={101}
          onSelectExercise={onSelectExercise}
          onChanged={onChanged}
        />,
      );

      const badge = screen.getByLabelText('personal record: volume for Bench Press');
      expect(badge).toBeInTheDocument();
      // The glyph alone meant nothing on hover (1.6 test pass); the title says what it marks.
      expect(badge).toHaveAttribute('title', 'Personal record: most volume in one workout');
    });

    it('does not badge volume on the first workout of an exercise', () => {
      const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
      renderWithQuery(
        <SessionSummary
          entries={entries}
          prFlags={flagsFor(entries)}
          loading={false}
          sessionId={101}
          onSelectExercise={onSelectExercise}
          onChanged={onChanged}
        />,
      );

      expect(screen.queryByLabelText('personal record: volume for Bench Press')).not.toBeInTheDocument();
    });

    it('badges a bodyweight exercise’s volume record on total reps', () => {
      const earlier = [
        {
          id: 90,
          startedAt: '2026-09-13T10:00:00Z',
          entries: [{ exerciseId: 2, exerciseName: 'Pull-Up', sets: [{ id: 9, weight: 0, reps: 10, unit: 'lb' }] }],
        },
      ];
      const entries = [
        {
          exerciseId: 2,
          exerciseName: 'Pull-Up',
          sets: [
            { id: 55, weight: 0, reps: 6, unit: 'lb' },
            { id: 56, weight: 0, reps: 6, unit: 'lb' },
          ],
        },
      ];
      renderWithQuery(
        <SessionSummary
          entries={entries}
          prFlags={flagsFor(entries, earlier)}
          loading={false}
          sessionId={101}
          onSelectExercise={onSelectExercise}
          onChanged={onChanged}
        />,
      );

      expect(screen.getByLabelText('personal record: volume for Pull-Up')).toBeInTheDocument();
    });

    // resilience.md axis D and the ordinary no-session case: the prop is optional and its absence
    // must render plain rows rather than throw.
    it('renders plain rows when no flags are supplied', () => {
      const entries = [{ exerciseId: 1, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
      renderWithQuery(
        <SessionSummary entries={entries} loading={false} sessionId={101} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
      );

      expect(screen.getByText('135lb×5')).toBeInTheDocument();
      expect(screen.queryByTitle(/^Personal record/)).not.toBeInTheDocument();
    });
  });

  // LogTab re-arms the volume-celebration latch off this -- removing an entry lowers that
  // exercise's session-volume record, and a latch left at the old value suppresses every genuine
  // new record below it, permanently. Reported as an argument rather than read from context here
  // so this component stays a leaf.
  it('reports which exercise was removed so the caller can re-arm its volume latch', async () => {
    const entries = [{ exerciseId: 42, exerciseName: 'Bench Press', sets: [{ id: 55, weight: 135, reps: 5, unit: 'lb' }] }];
    renderWithQuery(
      <SessionSummary entries={entries} loading={false} sessionId={101} personId={7} onSelectExercise={onSelectExercise} onChanged={onChanged} />,
    );
    listSessionSets.mockResolvedValue([{ id: 55 }]);

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(42));
  });
});
