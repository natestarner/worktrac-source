import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { getExerciseSummary } from '../../api/stats';
import { listSessionSets, logLiveSet } from '../../api/sets';
import { getHistory } from '../../api/sessions';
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
vi.mock('../../api/notes', () => ({ getSessionExerciseNote: vi.fn() }));
vi.mock('../../api/sessions', () => ({ getHistory: vi.fn() }));

const run = { id: 5, name: 'Run', trackingType: 'duration', isGlobal: true, tags: [], isFavorite: false };
const set = (distance, durationSeconds, distanceUnit = 'mi', weight = 0) => ({
  id: 1, weight, reps: 0, unit: 'lb', durationSeconds, distance, distanceUnit,
});
const best = (distance, durationSeconds, day, distanceUnit = 'mi') => ({
  distance, distanceUnit, durationSeconds, sessionStartedAt: `2026-12-${day}T17:00:00Z`,
});

function summary(last, extra = {}) {
  return {
    lastSession: last && { sessionId: 9, startedAt: '2026-12-22T17:00:00Z', sets: [last], note: null },
    best: last && { ...last, est1rm: null, sessionStartedAt: '2026-12-22T17:00:00Z' },
    heaviestWeightLb: last ? 0 : null,
    bestSessionVolume: null, volumeKind: last ? 'seconds' : null, bestVolumeSession: null,
    longestDistance: null, bestPace: null,
    ...extra,
  };
}

let showCelebration;

// Holds the draft for real, so a tap on the screen does to it what it does in the app.
function Screen(props) {
  const [draft, setDraft] = useState({ draftExerciseId: null, draftSource: null, draftSetCount: 0 });
  useAppState.mockReturnValue({
    ...draft,
    holdStartedAt: null,
    volumePrCelebrated: {},
    setDraft: (d) =>
      setDraft({
        weightDraft: d.weight, repsDraft: d.reps, durationDraft: d.durationSeconds,
        distanceDraft: d.distance ?? null, distanceUnitDraft: d.distanceUnit ?? null,
        draftExerciseId: d.exerciseId, draftSetCount: d.setCount, draftSource: d.source,
      }),
    setHoldStartedAt: vi.fn(), setRestTimer: vi.fn(), recordVolumePrCelebrated: vi.fn(), clearVolumePrCelebrated: vi.fn(),
  });
  return (
    <ExerciseDetail
      exercise={run} personId={7} editingSessionId={null} liveSession={null} loadType="bodyweight"
      refetchLiveSession={vi.fn()} onBack={vi.fn()} distanceStyle="pace" {...props}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  showCelebration = vi.fn();
  useAuth.mockReturnValue({ account: { defaultUnit: 'lb' }, people: [] });
  useUI.mockReturnValue({
    showCelebration, showToast: vi.fn(), startRestTimer: vi.fn(), openConfirm: vi.fn(),
    holdTimers: {}, startHoldTimer: vi.fn(), stopHoldTimer: vi.fn(),
  });
  getHistory.mockResolvedValue([]);
  listSessionSets.mockResolvedValue([]);
  logLiveSet.mockResolvedValue({ set: { id: 1 }, session: { id: 101 } });
  getExerciseSummary.mockResolvedValue(
    summary(set(4.1, 2190), { longestDistance: best(4.2, 2235, '05'), bestPace: best(3.2, 1674, '19') }),
  );
});

// Rendered, and past the moment before the last run is known, when the boxes are blank.
async function open(screenElement) {
  renderWithQuery(screenElement);
  await waitFor(() => expect(document.querySelector('.log-entry-card')).toHaveAttribute('data-ready', 'true'));
}

const logged = () => logLiveSet.mock.calls.at(-1)?.[1];
const logSet = () => fireEvent.click(screen.getByRole('button', { name: /Log set/ }));

describe('logging cardio with a distance', () => {
  it('fills in the last run, works out its pace, and logs both numbers', async () => {
    await open(<Screen />);
    expect(await screen.findByLabelText('Distance (mi)')).toHaveValue('4.1');
    expect(screen.getByLabelText('Time')).toHaveValue('36:30');
    expect(document.querySelector('.log-pace')).toHaveTextContent('8:54 /mi');
    expect(screen.queryByText('+ Add weight')).toBeNull();
    logSet();
    await waitFor(() => expect(logged()).toMatchObject({ exerciseId: 5, durationSeconds: 2190, distance: 4.1, distanceUnit: 'mi' }));
    expect(showCelebration).not.toHaveBeenCalled();
  });

  // 3.1 miles in 1:00 was saved, and took the pace record (Claude's regression, 2026-12-26).
  it('asks before logging a pace nobody goes, and logs it when told to', async () => {
    getExerciseSummary.mockResolvedValue(summary(set(3.1, 60)));
    await open(<Screen />);
    expect(await screen.findByLabelText('Distance (mi)')).toHaveValue('3.1');
    logSet();
    const { openConfirm, startRestTimer } = useUI();
    expect(openConfirm).toHaveBeenCalledWith(
      '3.1 mi in 1:00 is 0:19 /mi. That looks too fast, so check the distance and the time.',
      expect.any(Function),
      expect.objectContaining({ title: 'Is that pace right?', confirmLabel: 'Log it anyway', destructive: false }),
    );
    expect(startRestTimer).not.toHaveBeenCalled();
    expect(logLiveSet).not.toHaveBeenCalled();
    act(() => openConfirm.mock.calls[0][1]());
    await waitFor(() => expect(logged()).toMatchObject({ durationSeconds: 60, distance: 3.1 }));
  });

  it('lets the distance be left out', async () => {
    await open(<Screen />);
    const box = await screen.findByLabelText('Distance (mi)');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    expect(document.querySelector('.log-pace')).toHaveTextContent('Add a distance to see your pace');
    logSet();
    await waitFor(() => expect(logged()).toBeDefined());
    expect(logged()).not.toHaveProperty('distance', expect.anything());
  });

  it('shows the two records with their days, and what is left to beat', async () => {
    await open(<Screen />);
    const records = within(await screen.findByRole('list'));
    expect(records.getByText('Longest distance').closest('li')).toHaveTextContent('4.2 mi');
    expect(records.getByText('Best pace').closest('li')).toHaveTextContent('8:43 /mi');
    expect(screen.getByRole('status')).toHaveTextContent('0.2 mi farther for a Longest distance PR');
  });

  it('celebrates a farther, faster run for exactly that, not its time or volume as well', async () => {
    await open(<Screen />);
    const more = await screen.findByTitle('Increase Distance (mi)');
    fireEvent.click(more);
    fireEvent.click(more);
    expect(screen.getByRole('status')).toHaveTextContent('This would be a Longest distance PR');
    logSet();
    expect(showCelebration).toHaveBeenCalledWith(
      expect.objectContaining({
        prs: [
          { type: 'longestDistance', valueText: '4.3 mi', caption: '36:30 · 8:29 /mi', gain: { words: '0.1 mi', short: '+0.1 mi' } },
          { type: 'bestPace', label: 'Best pace', valueText: '8:29 /mi', caption: '4.3 mi in 36:30', gain: { words: '14 seconds per mile', short: '0:14 faster' } },
        ],
      }),
    );
  });

  it('waits for a time the first time, instead of making one up', async () => {
    getExerciseSummary.mockResolvedValue(summary(null));
    await open(<Screen />);
    expect(await screen.findByRole('button', { name: 'Enter a time' })).toHaveAttribute('disabled');
    fireEvent.click(screen.getByTitle('Increase Time'));
    expect(screen.getByLabelText('Time')).toHaveValue('0:05');
    expect(screen.getByRole('button', { name: /Log set/ })).toBeEnabled();
  });

  it('has hours on the wheel', async () => {
    await open(<Screen />);
    fireEvent.click(await screen.findByLabelText('Time'));
    fireEvent.keyDown(screen.getByRole('listbox', { name: 'Hours' }), { key: '1' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByLabelText('Time')).toHaveValue('1:36:30');
  });

  it('changes to kilometers from Customize without changing the run', async () => {
    await open(<Screen />);
    await screen.findByLabelText('Distance (mi)');
    fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kilometers' }));
    expect(screen.getByLabelText('Distance (km)')).toHaveValue('6.6');
    expect(screen.queryByLabelText('Added (lb)')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Vest or backpack' }));
    expect(screen.getByLabelText('Added (lb)')).toHaveValue('0');
  });

  it('says split for a rower, with meters and nothing to choose', async () => {
    getExerciseSummary.mockResolvedValue(summary(set(2000, 484, 'm')));
    await open(<Screen exercise={{ ...run, name: 'Rowing Machine' }} distanceStyle="split" />);
    expect(await screen.findByLabelText('Distance (m)')).toHaveValue('2,000');
    expect(document.querySelector('.log-pace')).toHaveTextContent('2:01 /500 m');
    fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
    expect(await screen.findByRole('switch', { name: 'Vest or backpack' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Distance in' })).toBeNull();
  });

  it('leaves a plank with its time alone', async () => {
    getExerciseSummary.mockResolvedValue(summary({ id: 1, weight: 0, reps: 0, unit: 'lb', durationSeconds: 60 }));
    await open(<Screen exercise={{ ...run, name: 'Plank' }} distanceStyle={null} />);
    expect(await screen.findByLabelText('Time')).toHaveValue('1:00');
    expect(screen.queryByLabelText(/Distance/)).toBeNull();
    expect(screen.getByText('+ Add weight')).toBeInTheDocument();
  });
});
