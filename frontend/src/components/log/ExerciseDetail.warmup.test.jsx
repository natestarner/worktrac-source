import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { getExerciseSummary } from '../../api/stats';
import { editSet, listSessionSets, logLiveSet } from '../../api/sets';
import { getSessionExerciseNote } from '../../api/notes';
import ExerciseDetail from './ExerciseDetail';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../api/stats', () => ({ getExerciseSummary: vi.fn() }));
vi.mock('../../api/sets', () => ({
  listSessionSets: vi.fn(), logLiveSet: vi.fn(), logSetIntoSession: vi.fn(), deleteSet: vi.fn(), editSet: vi.fn(),
}));
vi.mock('../../api/exercises', () => ({
  listCustomFields: vi.fn().mockResolvedValue([]),
  listExercises: vi.fn().mockResolvedValue([]),
  removeExercise: vi.fn(),
}));
vi.mock('../../api/notes', () => ({ getSessionExerciseNote: vi.fn().mockResolvedValue(null) }));
vi.mock('../../api/sessions', () => ({ getHistory: vi.fn().mockResolvedValue([]) }));

const bench = { id: 1, name: 'Bench Press', trackingType: 'strength', tags: [], isFavorite: false };
const HINT = 'Warm-up? Tap its number';
const onSetMarked = vi.fn();

function open() {
  return renderWithQuery(
    <ExerciseDetail
      exercise={bench} personId={7} editingSessionId={null} liveSession={{ id: 101 }}
      refetchLiveSession={vi.fn()} onBack={vi.fn()} onSetMarked={onSetMarked}
    />,
  );
}

// Newest first, as on screen: what each row is called, and its numbers.
const rows = () =>
  [...document.querySelectorAll('.log-sets-list > div')].map((row) => [
    row.querySelector('.sr-only').textContent,
    row.querySelector('[id^="set-row-"]').textContent,
  ]);
const marks = () => screen.getAllByRole('button', { name: 'Warm-up' });

beforeEach(() => {
  vi.clearAllMocks();
  getSessionExerciseNote.mockResolvedValue(null);
  localStorage.clear();
  useAuth.mockReturnValue({ account: { id: 9, defaultUnit: 'lb' }, people: [] });
  useAppState.mockReturnValue({
    weightDraft: 135, repsDraft: 8, durationDraft: 30, draftExerciseId: 1, draftSetCount: Number.MAX_SAFE_INTEGER, draftSource: 'user',
    volumePrCelebrated: {}, setDraft: vi.fn(), setHoldStartedAt: vi.fn(), setRestTimer: vi.fn(),
    recordVolumePrCelebrated: vi.fn(), clearVolumePrCelebrated: vi.fn(),
  });
  useUI.mockReturnValue({ showCelebration: vi.fn(), showToast: vi.fn(), startRestTimer: vi.fn(), openConfirm: vi.fn() });
  getExerciseSummary.mockResolvedValue({ lastSession: null, best: null });
  editSet.mockResolvedValue({});
});

describe('a tap on a set’s number', () => {
  it('makes it a warm-up, renumbers the sets after it, and takes it back on a second tap', async () => {
    // Read again after each edit, so it answers with what was saved.
    let saved = [{ id: 1, weight: 45, reps: 10, unit: 'lb' }, { id: 2, weight: 185, reps: 5, unit: 'lb' }];
    listSessionSets.mockImplementation(async () => saved);
    editSet.mockImplementation(async (id, { warmup }) => {
      saved = saved.map((s) => (s.id === id ? { ...s, warmup } : s));
      return saved.find((s) => s.id === id);
    });
    open();
    expect(await screen.findByText(HINT)).toBeInTheDocument();
    expect(rows()).toEqual([['Set 2', '185 lb × 5'], ['Set 1', '45 lb × 10']]);

    fireEvent.click(marks()[1]);
    await waitFor(() => expect(rows()).toEqual([['Set 1', '185 lb × 5'], ['Warm-up set', '45 lb × 10']]));
    expect(marks()[1]).toHaveAttribute('aria-pressed', 'true');
    expect(within(marks()[1]).getByText('W')).toBeInTheDocument();
    expect(screen.queryByText(HINT)).toBeNull();
    await waitFor(() => expect(editSet).toHaveBeenCalledWith(1, expect.objectContaining({ weight: 45, reps: 10, warmup: true })));
    expect(onSetMarked).toHaveBeenLastCalledWith(expect.objectContaining({ id: 1 }), true);

    fireEvent.click(marks()[1]);
    await waitFor(() => expect(rows()[1][0]).toBe('Set 1'));
    await waitFor(() => expect(editSet).toHaveBeenLastCalledWith(1, expect.objectContaining({ warmup: false })));
    expect(onSetMarked).toHaveBeenLastCalledWith(expect.objectContaining({ id: 1 }), false);
    // Used once is enough: the hint is gone for good.
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('works while the set is still saving, and the mark stands once it has', async () => {
    let land;
    let saved = [];
    listSessionSets.mockImplementation(async () => saved);
    logLiveSet.mockImplementation(() => new Promise((resolve) => { land = resolve; }));
    editSet.mockImplementation(async (id, { warmup }) => {
      saved = saved.map((s) => (s.id === id ? { ...s, warmup } : s));
      return saved[0];
    });
    open();
    fireEvent.click(await screen.findByText('Log set'));
    expect(await screen.findByText('Saving…')).toBeInTheDocument();
    fireEvent.click(marks()[0]);
    await waitFor(() => expect(rows()).toEqual([['Warm-up set', '135 lb × 8']]));
    // Its turn comes after the set's own save, so there is no set for it to miss.
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(editSet).not.toHaveBeenCalled();

    saved = [{ id: 501, weight: 135, reps: 8, unit: 'lb' }];
    land({ session: { id: 101, startedAt: new Date().toISOString() }, set: saved[0] });
    await waitFor(() => expect(editSet).toHaveBeenCalledWith(501, expect.objectContaining({ weight: 135, reps: 8, warmup: true })));
    await waitFor(() => expect(screen.queryByText('Saving…')).toBeNull());
    expect(rows()).toEqual([['Warm-up set', '135 lb × 8']]);
    expect(logLiveSet).toHaveBeenCalledTimes(1);
  });

  it('works on a set that has not synced, as an edit queued behind it', async () => {
    listSessionSets.mockResolvedValue([]);
    logLiveSet.mockImplementation(() => new Promise(() => {}));
    const { queryClient } = open();
    onlineManager.setOnline(false);
    try {
      fireEvent.click(await screen.findByText('Log set'));
      await waitFor(() => expect(rows()).toEqual([['Set 1', '135 lb × 8']]));
      fireEvent.click(marks()[0]);
      await waitFor(() => expect(rows()).toEqual([['Warm-up set', '135 lb × 8']]));
      const edit = queryClient.getMutationCache().getAll().find((m) => m.options.mutationKey[0] === 'editSet');
      expect(edit.state.variables).toMatchObject({ weight: 135, reps: 8, warmup: true });
      expect(editSet).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
