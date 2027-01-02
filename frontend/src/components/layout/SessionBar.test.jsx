import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SessionBar from './SessionBar';
import { IconClipboardList } from '../shared/icons';
import { startedLabel } from '../../utils/datetime';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useRestTimerPreference } from '../../hooks/useRestTimerPreference';
import { useSessionRecap } from '../../hooks/useSessionRecap';
import { endWorkout } from '../../api/sessions';
import { tryForceUpdate } from '../../lib/swUpdate';
import { askForReviewAfterWorkout, noteWorkoutEnded } from '../../lib/reviewPrompt';
import { useAuth } from '../../context/AuthContext';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { useRoutines } from '../../hooks/useRoutines';
import { routinesAnswer } from '../../test/mockRoutines';
import { useRunningRoutine } from '../../hooks/useRunningRoutine';
import { workoutRecords } from '../../utils/workoutHeadline';
import { historyDigests } from '../../utils/statsFromHistory';
import { queryClient } from '../../lib/queryClient';
import { queryKeys } from '../../api/queryKeys';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
// Nothing waits here from a finished workout; both read History itself.
const mockNoHistory = [];
vi.mock('../../hooks/useHistoryWithSavedSets', () => ({ useHistoryWithSavedSets: () => ({ history: mockNoHistory, historyWithSaved: mockNoHistory }) }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
// The exercise screen is a route; leaving it is useExerciseScreen's job (and its own test's). Here
// it is only "was the person sent back to their Log page".
const mockCloseExercise = vi.fn();
vi.mock('../log/useExerciseScreen', () => ({ useExerciseScreen: () => ({ closeExercise: mockCloseExercise }) }));
// "End workout" is now ReadOnlyWrapped, which reads the caller's membership. These tests render
// SessionBar without AuthProvider, so the hook is stubbed rather than the whole tree wrapped --
// an owner, which is what every assertion below is about.
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => ({ canWritePerson: () => true, isMember: false, isOwner: true, selfPersonId: null, visiblePeople: [] }),
}));
vi.mock('../../hooks/useLiveSession', () => ({ useLiveSession: vi.fn(), useLivePeople: () => new Set() }));
// The timed routine player's run (phase 4). None unless a test plays one.
let mockTimedPlay = null;
vi.mock('../../context/TimedPlayContext', () => ({
  useTimedPlay: () => mockTimedPlay ?? { run: null, isPlaying: false, inReview: false },
  usePlayClock: () => Date.now(),
}));
// Mocked like useLiveSession above: the recap's own assembly (history + catalog + pending writes)
// is covered by useSessionRecap's sources, and its wording by utils/sessionRecap.test.js. What
// matters here is that whatever it reports reaches the sheet and the toast.
vi.mock('../../hooks/useSessionRecap', () => ({ useSessionRecap: vi.fn() }));
const mockSaveAsRoutine = vi.fn();
vi.mock('../routines/useSaveAsRoutine', () => ({ useSaveAsRoutine: () => mockSaveAsRoutine }));
vi.mock('../../hooks/useRestTimerPreference', () => ({ useRestTimerPreference: vi.fn() }));
// The fold behind the sheet's headline, mocked like useSessionRecap: its assembly is
// useStatsFromHistory's own concern, its choice of words utils/workoutHeadline.test.js's. What
// matters here is that it is read at the End tap and reaches the sheet.
vi.mock('../../hooks/useStatsFromHistory', () => ({ useStatsFromHistory: vi.fn(), LIVE_WORKOUT_ID: null }));
vi.mock('../../api/sessions', () => ({ endWorkout: vi.fn().mockResolvedValue(), editSession: vi.fn() }));
vi.mock('../../lib/swUpdate', () => ({ tryForceUpdate: vi.fn() }));
vi.mock('../../lib/reviewPrompt', () => ({ noteWorkoutEnded: vi.fn(() => false), askForReviewAfterWorkout: vi.fn() }));
// The end-workout sheet reads the household (for its card's name and its "who else trains with
// you?" ask).
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));
// The Routines list, for the routine sheet's "Nth time" (phase 1d).
let mockPrograms = [];
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: () => ({ programs: mockPrograms, active: null }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));
// The program a workout is part of (useProgramAfter.test.js); its page is ProgramFinish.test.jsx's.
let mockProgram = null;
vi.mock('../programs/useProgramAfter', () => ({ useProgramAfter: () => mockProgram }));
vi.mock('../programs/ProgramFinish', () => ({
  default: ({ finishers, goesOn, onClose }) => (
    <div role="dialog" aria-label="Program finished">
      {finishers[0].personName} {finishers[0].program.name}{goesOn && ', goes on'}
      <button type="button" onClick={onClose}>Done</button>
    </div>
  ),
}));
// The running self-paced routine, null for none; its progress is routineProgress.test.js's.
vi.mock('../../hooks/useRunningRoutine', () => ({ useRunningRoutine: vi.fn(() => null) }));
// The routine's own contents are RoutineBar.test.jsx's; here, that the bar draws them and what it hands over.
vi.mock('./RoutineBar', () => ({
  default: ({ run, rest, onFinish, onEndWorkout }) => (
    <div data-testid="routine-bar" data-rest={rest ? rest.elapsed : ''}>
      {run.routine.name}
      <button type="button" onClick={onFinish}>Finish routine</button>
      {onEndWorkout && <button type="button" onClick={onEndWorkout}>End workout</button>}
    </div>
  ),
}));
// The workout's own contents are WorkoutBar.test.jsx's: here there is nothing logged yet.
vi.mock('../../hooks/useLastExercise', () => ({ useLastExercise: () => null }));
vi.mock('../log/useOpenExercise', () => ({ useOpenExercise: () => vi.fn() }));
// The routine sheet's record lines; the rule itself is workoutHeadline.test.js's.
vi.mock('../../utils/workoutHeadline', async (importOriginal) => ({
  ...(await importOriginal()),
  workoutRecords: vi.fn(() => []),
}));

function baseAppState(overrides = {}) {
  return {
    activePersonId: 7,
    editingSession: null,
    endRoutine: vi.fn(),
    setRestTimer: vi.fn(), forgetDraft: vi.fn(),
    ...overrides,
  };
}

function baseUI(overrides = {}) {
  return { restTimers: {}, showToast: vi.fn(), clearRestTimer: vi.fn(), ...overrides };
}

// The sheet's open state lives in UIContext (the routine card opens the same sheet), so the mock
// has to HOLD it: a real useState, run inside whichever component calls useUI. SessionBar is the
// one that reads it; EndWorkoutSheet's own call gets a separate, unused copy.
// `initialSheet` stands in for the routine card (LogTab) having opened it.
function mockUI(ui, initialSheet = null) {
  useUI.mockImplementation(function useMockUI() {
    const [endSheet, setEndSheet] = useState(initialSheet);
    return { endSheet, setEndSheet, ...ui };
  });
}

const liveSession = { id: 55, startedAt: '2026-07-15T12:00:00Z' };

function restTimer(overrides = {}) {
  return { 7: { startedAt: 1, targetSeconds: 90, elapsed: 0, capped: false, ...overrides } };
}

// The rest slot has no visible "Rest" text -- Playwright's getByText is a case-insensitive
// substring and this bar is on screen on the Settings tab too, where it would collide with the
// "Rest timer" toggle. Meaning lives in the role="img" label instead, which is also the hook both
// test layers select it by.
function restReadout() {
  return screen.queryByRole('img', { name: /^Rest / });
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppState.mockReturnValue(baseAppState());
  mockUI(baseUI());
  useLiveSession.mockReturnValue({ session: liveSession, refetch: vi.fn() });
  useRestTimerPreference.mockReturnValue([true, vi.fn()]);
  useSessionRecap.mockReturnValue({ exerciseCount: 3, setCount: 12, startedAt: liveSession.startedAt });
  useAuth.mockReturnValue({ people: [{ id: 7 }], account: { id: 1 }, refreshPeople: vi.fn() });
  useStatsFromHistory.mockReturnValue({ digests: [], status: 'loading', historyWindow: null });
  useRoutines.mockReturnValue(routinesAnswer({ routines: [] }));
  useRunningRoutine.mockReturnValue(null);
  workoutRecords.mockReturnValue([]);
  // The household ask's "It's just me" answer is remembered per account on the device.
  localStorage.clear();
  mockTimedPlay = null;
});

afterEach(() => {
  document.documentElement.style.removeProperty('--bottom-bar-height');
});

// A self-paced routine at its last step, the second one passed over.
const pushDayRun = {
  routine: { id: 9, name: 'Push Day', exercises: [1, 2, 3].map((exerciseId) => ({ exerciseId, exerciseName: `Lift ${exerciseId}` })) },
  index: 2,
  progress: { done: [true, false, true], skipped: [false, true, false], nextIndex: null, sets: [1, 0, 1].map((logged) => ({ logged, of: null })) },
  catalog: [],
};

describe('SessionBar with a self-paced routine', () => {
  it('draws the routine instead of the workout, with the rest timer', () => {
    useRunningRoutine.mockReturnValue(pushDayRun);
    mockUI(baseUI({ restTimers: restTimer({ elapsed: 30 }) }));
    render(<SessionBar />);

    expect(screen.getByRole('region', { name: 'Workout in progress' })).toContainElement(screen.getByTestId('routine-bar'));
    expect(screen.getByTestId('routine-bar')).toHaveAttribute('data-rest', '30');
    expect(screen.queryByText(/Workout in progress/)).not.toBeInTheDocument();
  });

  // On a phone Next is only here, and the workout opens with the first set.
  it('is there before the first set, with no workout to end', () => {
    useRunningRoutine.mockReturnValue(pushDayRun);
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    render(<SessionBar />);

    expect(screen.getByTestId('routine-bar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End workout' })).not.toBeInTheDocument();
  });

  it('Finish on the last exercise, with some not done, asks the routine\'s question', () => {
    useRunningRoutine.mockReturnValue(pushDayRun);
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'Finish routine' }));
    expect(screen.getByRole('dialog', { name: 'End Push Day?' })).toBeInTheDocument();
  });

  it('gives way to a past workout being edited', () => {
    useRunningRoutine.mockReturnValue(pushDayRun);
    useAppState.mockReturnValue(baseAppState({ editingSession: { id: 3 } }));
    render(<SessionBar />);

    expect(screen.queryByTestId('routine-bar')).not.toBeInTheDocument();
  });
});

describe('SessionBar visibility', () => {
  it('renders nothing when there is no live session', () => {
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    const { container } = render(<SessionBar />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the session and its start time for a real live session', () => {
    render(<SessionBar />);

    expect(screen.getByText(/Workout in progress/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End workout' })).toBeInTheDocument();
  });

  // While offline with no live session yet, ExerciseDetail's onMutate optimistically seeds a
  // PROVISIONAL session -- { id: null, startedAt: <clientLoggedAt> } -- into the same liveSession
  // cache useLiveSession reads. The bar gates on `session` TRUTHINESS, never `session.id`, which is
  // what makes it appear instantly (with an honest start time) in every connectivity mode rather
  // than waiting on a create-session round trip that may never complete.
  it('shows the bar for a provisional (id: null) offline live session', () => {
    useLiveSession.mockReturnValue({ session: { id: null, startedAt: '2026-07-22T09:00:00Z' }, refetch: vi.fn() });
    render(<SessionBar />);

    expect(screen.getByText(/Workout in progress/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End workout' })).toBeInTheDocument();
  });

  // Editing a past session is an editor, not a live session, and its own date/time card stays in
  // flow in LogTab. Mirrors the `!editingSession && liveSession` condition the banner this replaces
  // used, so the two can never both claim the screen.
  it('stays hidden while a past session is being edited', () => {
    useAppState.mockReturnValue(baseAppState({ editingSession: { id: 3, startedAt: 'x' } }));
    const { container } = render(<SessionBar />);

    expect(container).toBeEmptyDOMElement();
  });

  // Today's start reads exactly as it always has; an earlier one says which day.
  it('says when a workout started before today', () => {
    const at = (daysAgo, h, mi) => {
      const d = new Date();
      d.setDate(d.getDate() - daysAgo);
      d.setHours(h, mi, 0, 0);
      return d.toISOString();
    };
    expect(startedLabel(at(0, 9, 5))).toMatch(/^9:05\sAM$/);
    expect(startedLabel(at(1, 23, 40))).toMatch(/^yesterday 11:40\sPM$/);
    expect(startedLabel(at(3, 9, 5))).toMatch(/^[A-Z][a-z]{2} \d{1,2}(, \d{4})?, 9:05\sAM$/);
  });

  it('degrades to the label alone if a session somehow has no start time', () => {
    useLiveSession.mockReturnValue({ session: { id: 55 }, refetch: vi.fn() });
    render(<SessionBar />);

    // Never "started Invalid Date".
    expect(screen.getByText('Workout in progress')).toBeInTheDocument();
  });
});

// The bar is position: fixed, so nothing reserves room for it automatically. Without this the bar
// covers the end of every tab -- above all the full-width "Log set" button. It is set on
// documentElement because one of the three consumers (ServiceWorkerUpdater) is mounted outside
// .app-shell and so inherits nothing from it.
describe('SessionBar reserved space', () => {
  it('reserves its height while mounted and releases it when the session ends', () => {
    const { rerender } = render(<SessionBar />);
    expect(document.documentElement.style.getPropertyValue('--bottom-bar-height')).toBe('var(--session-bar-height)');

    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    rerender(<SessionBar />);
    expect(document.documentElement.style.getPropertyValue('--bottom-bar-height')).toBe('');
  });

  it('reserves nothing when it never renders', () => {
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    render(<SessionBar />);

    expect(document.documentElement.style.getPropertyValue('--bottom-bar-height')).toBe('');
  });

  it('releases the reservation on unmount', () => {
    const { unmount } = render(<SessionBar />);
    unmount();

    expect(document.documentElement.style.getPropertyValue('--bottom-bar-height')).toBe('');
  });
});

describe('SessionBar rest readout', () => {
  it('shows nothing in the rest slot when no timer is running', () => {
    render(<SessionBar />);
    expect(restReadout()).toBeNull();
  });

  it('shows elapsed alone while under the target', () => {
    mockUI(baseUI({ restTimers: restTimer({ elapsed: 72 }) }));
    render(<SessionBar />);

    expect(restReadout()).toHaveAccessibleName('Rest 1:12');
    expect(screen.getByText('1:12')).toBeInTheDocument();
  });

  // Overrun is the number the old countdown destroyed by deleting itself at zero.
  it('adds the overage once past the target', () => {
    mockUI(baseUI({ restTimers: restTimer({ elapsed: 112 }) }));
    render(<SessionBar />);

    expect(restReadout()).toHaveAccessibleName('Rest 1:52, 0:22 past target');
    expect(screen.getByText('1:52')).toBeInTheDocument();
    // The word carries the meaning; colour only reinforces it. It was "−0:22", which read as time
    // remaining rather than time over.
    expect(screen.getByText(/0:22 over/)).toBeInTheDocument();
    expect(screen.queryByText(/−/)).toBeNull();
  });

  it('freezes both numbers at the ceiling instead of climbing forever', () => {
    mockUI(baseUI({ restTimers: restTimer({ elapsed: 600, capped: true }) }));
    render(<SessionBar />);

    expect(screen.getByText('10:00')).toBeInTheDocument();
    expect(screen.getByText(/8:30 over/)).toBeInTheDocument();
  });

  it('fills the progress bar proportionally and stops at full', () => {
    mockUI(baseUI({ restTimers: restTimer({ elapsed: 45 }) }));
    const { container, rerender } = render(<SessionBar />);
    expect(container.querySelector('.session-bar-progress').style.width).toBe('50%');

    mockUI(baseUI({ restTimers: restTimer({ elapsed: 300 }) }));
    rerender(<SessionBar />);
    expect(container.querySelector('.session-bar-progress').style.width).toBe('100%');
  });

  // The preference suppresses the READOUT, not the session. Someone who has switched their rest
  // timer off still has a workout to end.
  it('hides the readout but keeps the bar when the rest timer preference is off', () => {
    useRestTimerPreference.mockReturnValue([false, vi.fn()]);
    mockUI(baseUI({ restTimers: restTimer({ elapsed: 45 }) }));
    render(<SessionBar />);

    expect(restReadout()).toBeNull();
    expect(screen.getByText(/Workout in progress/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End workout' })).toBeInTheDocument();
  });

  // Per-person isolation: restTimers is keyed by personId, so someone else's running timer must
  // never surface on the active person's bar.
  it("never shows another person's rest timer", () => {
    mockUI(baseUI({ restTimers: { 8: { startedAt: 1, targetSeconds: 90, elapsed: 45, capped: false } } }));
    render(<SessionBar />);

    expect(restReadout()).toBeNull();
  });
});

describe('SessionBar end workout', () => {
  async function endTheWorkout() {
    // The bar's button and the sheet's share the label once the sheet is open -- the sheet's is the
    // one added last.
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'End workout' }).at(-1));
  }

  it("ends the workout, ends the routine, and returns to the person's picker", async () => {
    const appState = baseAppState();
    useAppState.mockReturnValue(appState);
    render(<SessionBar />);

    await endTheWorkout();

    await waitFor(() => expect(endWorkout).toHaveBeenCalledWith(7, expect.any(String)));
    expect(appState.endRoutine).toHaveBeenCalled();
    expect(mockCloseExercise).toHaveBeenCalled();
  });

  // The tap's time travels with the queued end, so an end that reaches the server late (no signal,
  // a cold start) does not stretch the workout in History (WorkoutSessionService#endWorkout).
  it('sends the time End was tapped, not the time the request lands', async () => {
    useAppState.mockReturnValue(baseAppState());
    render(<SessionBar />);
    const before = Date.now();
    await endTheWorkout();
    const after = Date.now();

    await waitFor(() => expect(endWorkout).toHaveBeenCalled());
    const endedAt = Date.parse(endWorkout.mock.calls[0][1]);
    expect(endedAt).toBeGreaterThanOrEqual(before);
    expect(endedAt).toBeLessThanOrEqual(after);
  });

  it("stops that person's rest timer, in memory AND on disk", async () => {
    const appState = baseAppState();
    useAppState.mockReturnValue(appState);
    const clearRestTimer = vi.fn();
    mockUI(baseUI({ clearRestTimer, restTimers: restTimer({ elapsed: 30 }) }));
    render(<SessionBar />);

    await endTheWorkout();

    await waitFor(() => expect(endWorkout).toHaveBeenCalledWith(7, expect.any(String)));
    expect(clearRestTimer).toHaveBeenCalledWith(7);
    // Clearing only the in-memory copy leaves the persisted start for AppShell to resume on the
    // next mount -- a rest timer for a workout that is over.
    expect(appState.setRestTimer).toHaveBeenCalledWith({});
    expect(appState.forgetDraft).toHaveBeenCalledWith(7);
  });

  // A forced update reloads the page, so with a end-workout sheet to show it waits for the sheet
  // to close -- at the End tap it would reload the page out from under the sheet.
  it('is a forced-reload trigger point, once the end-workout sheet closes', async () => {
    render(<SessionBar />);

    await endTheWorkout();
    expect(await screen.findByRole('dialog', { name: 'Workout done' })).toBeInTheDocument();
    expect(tryForceUpdate).not.toHaveBeenCalled();

    // The X: with the household question showing, its two answers replace Done.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(tryForceUpdate).toHaveBeenCalledTimes(1);
    expect(tryForceUpdate.mock.calls[0][1]).toBe(7);
    expect(screen.queryByRole('dialog', { name: 'Workout done' })).not.toBeInTheDocument();
  });

  // The App Store rating sheet is counted at the End tap but asked for only once ours has closed,
  // so Apple's never covers the numbers. Escape is one of the sheet's exits, and must do the same.
  it('asks for a rating only after the sheet closes, and only when the End tap said it was due', async () => {
    noteWorkoutEnded.mockReturnValueOnce(true);
    render(<SessionBar />);

    await endTheWorkout();
    const sheet = await screen.findByRole('dialog', { name: 'Workout done' });
    expect(askForReviewAfterWorkout).not.toHaveBeenCalled();

    fireEvent.keyDown(sheet, { key: 'Escape' });

    expect(askForReviewAfterWorkout).toHaveBeenCalledWith({ due: true });
  });

  describe('End and save as a routine', () => {
    const SAVE = 'End and save as a routine';
    const entry = (id, extra) => ({ exerciseId: id, exerciseName: `Lift ${id}`, sets: [{ id, weight: 50, reps: 8 }], ...extra });
    const withWorkout = (entries) =>
      useStatsFromHistory.mockReturnValue({ digests: [], status: 'ready', historyWindow: null, live: null, history: [{ ...liveSession, entries }] });
    const ask = () => fireEvent.click(screen.getByRole('button', { name: 'End workout' }));

    it('ends the workout and hands its exercises to the builder, with nothing else on top of it', async () => {
      noteWorkoutEnded.mockReturnValueOnce(true);
      const entries = [entry(1), entry(2), entry(3)];
      withWorkout(entries);
      render(<SessionBar />);

      ask();
      // The Routines tab's own icon on it (Nate, 2026-12-27: it "should at least carry the routine icon").
      const { container: routines } = render(<IconClipboardList />);
      const icon = screen.getByRole('button', { name: SAVE }).querySelector('svg');
      expect(icon?.innerHTML).toBe(routines.querySelector('svg').innerHTML);

      fireEvent.click(screen.getByRole('button', { name: SAVE }));

      await waitFor(() => expect(endWorkout).toHaveBeenCalledWith(7, expect.any(String)));
      expect(mockSaveAsRoutine).toHaveBeenCalledWith(entries);
      // Not "Who else trains with you?" (due here), the rating ask, or the reload.
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(askForReviewAfterWorkout).not.toHaveBeenCalled();
      expect(tryForceUpdate).not.toHaveBeenCalled();
    });

    it.each([
      ['used a routine', [entry(1), entry(2, { routineName: 'Push Day' }), entry(3)]],
      ['this device can only list part of', [entry(1), entry(2)]],
    ])('is not offered for a workout that %s', (_, entries) => {
      withWorkout(entries);
      render(<SessionBar />);

      ask();

      expect(screen.getByRole('dialog', { name: 'End this workout?' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: SAVE })).not.toBeInTheDocument();
    });
  });

  // Ending a workout used to report only a state transition ("Workout ended.") while the session's
  // own numbers sat unused in the cache. The sheet names them as it asks, and keeps the SAME count
  // after the End -- not a recount against a cache the End has cleared.
  it('shows what was actually done while asking, and keeps it after the End', async () => {
    const showToast = vi.fn();
    mockUI(baseUI({ showToast }));
    // Anchored to now, not to `liveSession`'s fixed date: the duration is measured against the real
    // clock, so a literal startedAt would render however long ago that date happens to be.
    const startedAt = new Date(Date.now() - 47 * 60 * 1000).toISOString();
    useSessionRecap.mockReturnValue({ exerciseCount: 3, setCount: 12, startedAt });
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    const asking = within(screen.getByRole('dialog', { name: 'End this workout?' }));
    expect(asking.getByText('3')).toBeInTheDocument();
    expect(asking.getByText('exercises')).toBeInTheDocument();
    expect(asking.getByText('12')).toBeInTheDocument();
    expect(asking.getByText('47')).toBeInTheDocument();

    // The End nulls the live session; a recount here would report an empty workout.
    useSessionRecap.mockReturnValue({ exerciseCount: 0, setCount: 0, startedAt: null });
    fireEvent.click(screen.getAllByRole('button', { name: 'End workout' }).at(-1));

    const sheet = within(await screen.findByRole('dialog', { name: 'Workout done' }));
    expect(sheet.getByText('3')).toBeInTheDocument();
    expect(sheet.getByText('exercises')).toBeInTheDocument();
    expect(sheet.getByText('12')).toBeInTheDocument();
    expect(sheet.getByText('sets')).toBeInTheDocument();
    expect(sheet.getByText('47')).toBeInTheDocument();
    expect(sheet.getByText('minutes')).toBeInTheDocument();
    // The sheet replaces the toast; it does not add to it.
    expect(showToast).not.toHaveBeenCalled();
  });

  // One dialog, not a confirm followed by a summary: the card is on the question itself, and
  // Cancel leaves the workout running with none of the after-End work done.
  it('asks on the card itself, and Cancel ends nothing', async () => {
    const appState = baseAppState();
    useAppState.mockReturnValue(appState);
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    const asking = screen.getByRole('dialog', { name: 'End this workout?' });
    expect(asking.querySelector('.brand-card')).not.toBeNull();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    fireEvent.click(within(asking).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(endWorkout).not.toHaveBeenCalled();
    expect(appState.endRoutine).not.toHaveBeenCalled();
    expect(tryForceUpdate).not.toHaveBeenCalled();
    expect(askForReviewAfterWorkout).not.toHaveBeenCalled();
    expect(screen.getByText(/Workout in progress/)).toBeInTheDocument();
  });

  // The sheet outlives the bar (so the post-End question can), which means a sheet still ASKING
  // when the workout ends elsewhere -- another device's End, seen on a refetch -- must close too,
  // rather than offer to end a workout that is already over.
  it('closes a sheet still asking once the workout has ended elsewhere', () => {
    const { rerender } = render(<SessionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(screen.getByRole('dialog', { name: 'End this workout?' })).toBeInTheDocument();

    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    rerender(<SessionBar />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tryForceUpdate).not.toHaveBeenCalled();
  });

  // The headline is chosen at the End tap, from the fold with this workout (session 55) still in
  // it, and handed to the sheet -- never recomputed there, where the workout has left the live fold.
  it('leads the sheet with the headline read at the End tap', async () => {
    const set = (weight) => [{ weight, reps: 5, durationSeconds: null, unit: 'lb' }];
    const bench = (id, startedAt, weight) => ({
      id, startedAt, endedAt: null, manual: false,
      entries: [{ exerciseId: 1, exerciseName: 'Bench Press', note: null, sets: set(weight) }],
    });
    const now = new Date().toISOString();
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    useStatsFromHistory.mockReturnValue({
      digests: historyDigests([bench(55, now, 120), bench(54, weekAgo, 100)]),
      status: 'ready',
      historyWindow: null,
    });
    // The End reads the ended workout's id from the live-session cache, as it always has.
    queryClient.setQueryData(queryKeys.liveSession(7), liveSession);
    render(<SessionBar />);

    // Live while asking, from the same fold.
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    const asking = screen.getByRole('dialog', { name: 'End this workout?' });
    expect(asking.querySelector('.brand-card__headline')).toHaveTextContent(/^A new best on Bench Press\.$/);
    // Captured at the tap: after it the workout has left the live fold.
    useStatsFromHistory.mockReturnValue({ digests: [], status: 'ready', historyWindow: null });
    fireEvent.click(screen.getAllByRole('button', { name: 'End workout' }).at(-1));

    // Read as the paragraph's whole text: the lit words are their own <em>, and RTL's getByText
    // matches only an element's direct text.
    const dialog = await screen.findByRole('dialog', { name: 'Workout done' });
    const headline = dialog.querySelector('.brand-card__headline');
    expect(headline).toHaveTextContent(/^A new best on Bench Press\.$/);
    expect(headline.querySelector('em')).toHaveTextContent('Bench Press');
  });

  it('shows the numbers alone when History is not on this device', async () => {
    render(<SessionBar />);
    await endTheWorkout();

    const dialog = await screen.findByRole('dialog', { name: 'Workout done' });
    expect(within(dialog).getByText('sets')).toBeInTheDocument();
    expect(dialog.querySelector('.brand-card__headline')).toBeNull();
  });

  // The household question shows only while it is unanswered, and only to someone who can act on
  // it: a member cannot add people (MANAGE_PEOPLE is owner-only).
  it('asks who else trains with you while the household is one person', async () => {
    render(<SessionBar />);
    await endTheWorkout();

    const sheet = within(await screen.findByRole('dialog', { name: 'Workout done' }));
    expect(sheet.getByText('Who else trains with you?')).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Add a person' })).toBeInTheDocument();
  });

  // The card says whose workout it was -- on a shared device that matters -- and once there is a
  // second person the question has been answered, so there is nothing to ask: the End closes the
  // sheet, and the after-End work runs then.
  it('names the person on the card, and closes at the End once the household has a second person', async () => {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Sam' }, { id: 8, name: 'Alex' }], account: { id: 1 } });
    noteWorkoutEnded.mockReturnValueOnce(true);
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(within(screen.getByRole('dialog', { name: 'End this workout?' })).getByText('Sam')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'End workout' }).at(-1));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(endWorkout).toHaveBeenCalledWith(7, expect.any(String)));
    expect(tryForceUpdate).toHaveBeenCalledTimes(1);
    expect(askForReviewAfterWorkout).toHaveBeenCalledWith({ due: true });
  });

  // Nate, 2026-12-31: a trainer's End, while the client is logging on their own phone.
  it("names whose workout it is when it isn't yours, and says when their last set was", () => {
    const refetch = vi.fn();
    const live = (minutes) => ({ session: { id: 55, startedAt: '2026-01-01T10:00:00Z', lastActivityAt: new Date(Date.now() - minutes * 60_000).toISOString() }, refetch });
    useLiveSession.mockReturnValue(live(1));
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Una', isPrimary: false }, { id: 8, name: 'Alex', isPrimary: true }], account: { id: 1 } });
    const { unmount } = render(<SessionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(within(screen.getByRole('dialog', { name: 'End Una’s workout?' })).getByText('Una’s last set was 1 minute ago.')).toBeInTheDocument();
    expect(refetch).toHaveBeenCalled();
    unmount();

    useLiveSession.mockReturnValue(live(40)); // long enough ago to have gone home
    render(<SessionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(screen.getByRole('dialog', { name: 'End Una’s workout?' })).toBeInTheDocument();
    expect(screen.queryByText(/last set was/)).toBeNull();
  });

  // 2.7's end user test, GAP-F10: ended here, it stayed "Next" in the program.
  it('says where to end a program’s workout that somebody started on their own phone', () => {
    const people = (hasOwnLogin) => useAuth.mockReturnValue({ people: [{ id: 7, name: 'Una', isPrimary: false, hasOwnLogin }, { id: 8, name: 'Alex', isPrimary: true }], account: { id: 1 } });
    const theirs = { id: 55, startedAt: '2026-01-01T10:00:00Z' };
    useLiveSession.mockReturnValue({ session: theirs, refetch: vi.fn() });
    useStatsFromHistory.mockReturnValue({ digests: [], status: 'ready', historyWindow: null, live: null, history: [{ ...theirs, entries: [], runs: [{ routineName: 'Pull Day', program: { id: 3, name: 'Spring Plan', week: 1 } }] }] });
    people(true);
    const { unmount } = render(<SessionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(screen.getByText('End it on Una’s phone, so it’s ticked in Spring Plan.')).toBeInTheDocument();
    unmount();
    people(false);
    render(<SessionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(screen.getByText('End it on the phone it was started on, so it’s ticked in Spring Plan.')).toBeInTheDocument();
  });

  // Nate, 2027-01-02: the same for one's own, started on another phone; never once it is ticked, or not in the program.
  it('says so for one’s own program’s workout too, until it is ticked', () => {
    const mine = { id: 55, startedAt: '2026-01-01T10:00:00Z' };
    useLiveSession.mockReturnValue({ session: mine, refetch: vi.fn() });
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Alex', isPrimary: true }], account: { id: 1 } });
    useStatsFromHistory.mockReturnValue({ digests: [], status: 'ready', historyWindow: null, live: null, history: [{ ...mine, entries: [], runs: [{ routineName: 'Pull Day', program: { id: 3, name: 'Spring Plan', week: 1 } }] }] });
    const line = 'End it on the phone it was started on, so it’s ticked in your program.';
    const says = (entries) => {
      mockPrograms = entries ? [{ id: 3, mine: { entries } }] : [];
      const { unmount } = render(<SessionBar />);
      fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
      const said = screen.queryByText(line) != null;
      unmount();
      return said;
    };
    expect(says([])).toBe(true);
    expect(says([{ kind: 'DONE', happenedAt: '2026-01-01T10:30:00Z' }])).toBe(false);
    expect(says(null)).toBe(false);
    mockPrograms = [];
  });

  // 2.7's end user test, SAV-F9: End's second tap landed on Done, and the card was gone unseen. A keyboard isn't held back.
  it('keeps the finished workout’s card through a double tap on End', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(10_000);
    render(<SessionBar />);
    await endTheWorkout();
    const done = await screen.findByRole('button', { name: 'Done' });
    now.mockReturnValue(10_300);
    fireEvent.click(done, { detail: 2 });
    expect(screen.getByRole('dialog', { name: 'Workout done' })).toBeInTheDocument();
    now.mockReturnValue(10_600);
    fireEvent.click(done, { detail: 1 });
    expect(screen.queryByRole('dialog', { name: 'Workout done' })).not.toBeInTheDocument();
    now.mockRestore();
  });

  // Without an answer that sticks, someone who trains alone was asked after every workout.
  it('stops asking once a finished workout is closed with the offer on it', async () => {
    const { unmount } = render(<SessionBar />);
    await endTheWorkout();
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));

    expect(screen.queryByRole('dialog', { name: 'Workout done' })).not.toBeInTheDocument();
    expect(tryForceUpdate).toHaveBeenCalledTimes(1);
    unmount();

    render(<SessionBar />);
    await endTheWorkout();
    expect(screen.queryByRole('dialog', { name: 'Workout done' })).not.toBeInTheDocument();
    expect(screen.queryByText('Who else trains with you?')).not.toBeInTheDocument();
  });

  // Adding a person swaps the sheet for the add-person dialog rather than stacking a second
  // dialog on it, and closing that dialog is the sheet's close -- so the deferred work still runs
  // exactly once.
  it('hands over to the add-person dialog, whose close is the sheet’s close', async () => {
    render(<SessionBar />);
    await endTheWorkout();

    fireEvent.click(await screen.findByRole('button', { name: 'Add a person' }));
    expect(screen.queryByRole('dialog', { name: 'Workout done' })).not.toBeInTheDocument();
    const addDialog = await screen.findByRole('dialog', { name: 'Add a person' });

    fireEvent.click(within(addDialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog', { name: 'Add a person' })).not.toBeInTheDocument();
    expect(tryForceUpdate).toHaveBeenCalledTimes(1);
  });

  // A workout with nothing in it is real -- a mis-tap on "Log set" that was then deleted, or a
  // session someone else's set started on a shared device. Reporting "0 exercises · 0 sets" would
  // be worse than the plain sentence, so the recap suppresses itself and the caller falls back.
  // A workout WITH sets whose sheet closes at the End (nothing to ask) said nothing: its card had
  // shown before the tap, then the page simply reset (1.5 test pass). The toast says where it went.
  // (Where the sheet stays open as "Workout done", that IS the confirmation -- see above.)
  it('says the workout was saved when the sheet closes at the End', async () => {
    const showToast = vi.fn();
    mockUI(baseUI({ showToast }));
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Sam' }, { id: 8, name: 'Alex' }], account: { id: 1 } });
    useSessionRecap.mockReturnValue({ exerciseCount: 3, setCount: 12, startedAt: liveSession.startedAt });
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'End workout' }).at(-1));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Workout saved to History'));
  });

  it('falls back to the plain sentence when there is nothing to report', async () => {
    const showToast = vi.fn();
    mockUI(baseUI({ showToast }));
    useSessionRecap.mockReturnValue({ exerciseCount: 0, setCount: 0, startedAt: liveSession.startedAt });
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));
    expect(screen.queryByText(/exercises ·/)).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'End workout' }).at(-1));

    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast.mock.calls[0][0]).toBe('Workout ended. Logging a set anytime starts a new one.');
    // No card and nothing to ask, so the End closes the sheet and the forced update runs at once.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tryForceUpdate).toHaveBeenCalledTimes(1);
  });
});

// Finish routine and End routine (LogTab's routine card) open the SAME sheet, as the routine's
// question: three choices, each naming what it ends, under the routine's card.
describe('SessionBar end routine', () => {
  // Nate, 2026-12-26: a finished routine ends on the workout's own card.
  describe('with every exercise done', () => {
    const finishedSheet = {
      personId: 7,
      ended: false,
      routine: { name: 'Push Day', status: '2 of 2 done', hadSets: true, finished: true },
    };

    it('is the workout\'s own sheet, and End workout ends both', async () => {
      const appState = baseAppState();
      useAppState.mockReturnValue(appState);
      mockUI(baseUI(), finishedSheet);
      render(<SessionBar />);

      const dialog = screen.getByRole('dialog', { name: 'End this workout?' });
      expect(dialog.querySelector('.brand-card')).not.toBeNull();
      expect(within(dialog).queryByText(/2 of 2 done/)).not.toBeInTheDocument();
      expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['', 'Keep logging', 'End workout']);

      fireEvent.click(within(dialog).getByRole('button', { name: 'End workout' }));
      await waitFor(() => expect(appState.endRoutine).toHaveBeenCalled());
      expect(screen.queryByRole('dialog', { name: 'End this workout?' })).not.toBeInTheDocument();
    });

    it('Keep logging ends the routine only', () => {
      const appState = baseAppState();
      useAppState.mockReturnValue(appState);
      mockUI(baseUI(), finishedSheet);
      render(<SessionBar />);

      fireEvent.click(screen.getByRole('button', { name: 'Keep logging' }));
      expect(appState.endRoutine).toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText('Workout in progress', { exact: false })).toBeInTheDocument();
    });

    it('closing it changes nothing', () => {
      const appState = baseAppState();
      useAppState.mockReturnValue(appState);
      mockUI(baseUI(), finishedSheet);
      render(<SessionBar />);

      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(appState.endRoutine).not.toHaveBeenCalled();
    });
  });

  const routineSheet = {
    personId: 7,
    ended: false,
    routine: { name: 'Push Day', status: '1 of 2 done', skipped: [2] },
  };

  function openRoutineSheet() {
    mockUI(baseUI(), routineSheet);
  }

  // With nothing logged in the routine there is nothing to report: the question, the status and the
  // three choices.
  it('asks about the routine, with the workout\'s card, and says the workout keeps going', () => {
    openRoutineSheet();
    render(<SessionBar />);

    const dialog = screen.getByRole('dialog', { name: 'End Push Day?' });
    const sheet = within(dialog);
    expect(sheet.getByText('1 of 2 done · 1 skipped')).toBeInTheDocument();
    expect(dialog.querySelector('.brand-card')).not.toBeNull();
    expect(sheet.getByText('Your workout keeps going until you end it.')).toBeInTheDocument();
    expect(sheet.getAllByRole('button').map((b) => b.textContent)).toEqual([
      '',
      'End routine & workout',
      'End routine only',
      'Back to routine',
    ]);
  });

  // 2.7's end user test, TMR-F8: done on the Watch, it ticks no step here, and it wasn't skipped.
  it('calls no exercise skipped that has a set in this workout', () => {
    openRoutineSheet();
    useStatsFromHistory.mockReturnValue({ digests: [], status: 'ready', historyWindow: null, live: null, history: [{ ...liveSession, entries: [{ exerciseId: 2, exerciseName: 'Press', sets: [{ id: 1, weight: 50, reps: 8 }] }] }] });
    render(<SessionBar />);
    expect(screen.getByText('1 of 2 done')).toBeInTheDocument();
  });

  it('"End routine only" ends the routine and leaves the workout and the screen alone', () => {
    const appState = baseAppState();
    useAppState.mockReturnValue(appState);
    openRoutineSheet();
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End routine only' }));

    expect(appState.endRoutine).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(endWorkout).not.toHaveBeenCalled();
    expect(mockCloseExercise).not.toHaveBeenCalled();
    expect(tryForceUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(/Workout in progress/)).toBeInTheDocument();
  });

  it('"Back to routine" ends nothing', () => {
    const appState = baseAppState();
    useAppState.mockReturnValue(appState);
    openRoutineSheet();
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'Back to routine' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(appState.endRoutine).not.toHaveBeenCalled();
    expect(endWorkout).not.toHaveBeenCalled();
    expect(tryForceUpdate).not.toHaveBeenCalled();
  });

  // Exactly the End workout tap, with no second "are you sure?".
  it('"End routine & workout" with nothing in the routine ends both', async () => {
    const appState = baseAppState();
    useAppState.mockReturnValue(appState);
    openRoutineSheet();
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End routine & workout' }));

    await waitFor(() => expect(endWorkout).toHaveBeenCalledWith(7, expect.any(String)));
    expect(appState.endRoutine).toHaveBeenCalled();
    expect(mockCloseExercise).toHaveBeenCalled();
    const done = await screen.findByRole('dialog', { name: 'Workout done' });
    expect(within(done).getByText('12')).toBeInTheDocument();
  });

  // ONE sheet for a routine with a set in it (Nate, 2026-12-06): the workout's card, which time this
  // is and the new records, shown while it asks; whatever is chosen, nothing follows it.
  describe('the routine\'s one sheet', () => {
    const run = { key: 'run-1', routineId: 4, routineName: 'Push Day', startedAt: new Date(Date.now() - 52 * 60000).toISOString() };
    const doneSheet = { ...routineSheet, routine: { ...routineSheet.routine, hadSets: true } };

    beforeEach(() => {
      useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Sam' }], account: { id: 1 }, refreshPeople: vi.fn() });
      // Done 5 times before, and this run not counted yet.
      useRoutines.mockReturnValue(routinesAnswer({ routines: [{ id: 4, name: 'Push Day', timesDone: 5, lastRunKey: 'older' }] }));
    });

    function cardValues(dialog) {
      return [...dialog.querySelectorAll('.brand-card__stat')].map((stat) => stat.textContent);
    }

    // The workout began with the routine, so the routine's card is the workout's numbers over the
    // run's own time.
    it('shows the routine\'s card and which time this is while it asks', () => {
      useAppState.mockReturnValue(baseAppState({ routineRun: { ...run, freshWorkout: true } }));
      mockUI(baseUI(), doneSheet);
      render(<SessionBar />);

      const dialog = screen.getByRole('dialog', { name: 'End Push Day?' });
      expect(within(dialog).getByText('1 of 2 done · 1 skipped · 6th time')).toBeInTheDocument();
      expect(within(dialog).getByText('Nate')).toBeInTheDocument();
      expect(cardValues(dialog)).toEqual(['3exercises', '12sets', '52minutes']);
      expect(within(dialog).getByRole('button', { name: 'End routine & workout' })).toBeInTheDocument();
    });

    // The workout began before the routine: still the whole workout's card, over its own time. It used
    // to be a thin card of the routine's steps, with the workout's after it (Nate, 2026-12-25).
    it('shows the whole workout when it began before the routine', () => {
      useAppState.mockReturnValue(baseAppState({ routineRun: { ...run, startedAt: new Date(Date.now() - 5 * 60000).toISOString() } }));
      mockUI(baseUI(), doneSheet);
      render(<SessionBar />);

      const values = cardValues(screen.getByRole('dialog', { name: 'End Push Day?' }));
      expect(values.slice(0, 2)).toEqual(['3exercises', '12sets']);
      expect(values).not.toContain('5minutes');
    });

    it('does not count the run twice once the list already has it', () => {
      useAppState.mockReturnValue(baseAppState({ routineRun: run }));
      useRoutines.mockReturnValue(routinesAnswer({ routines: [{ id: 4, name: 'Push Day', timesDone: 6, lastRunKey: 'run-1' }] }));
      mockUI(baseUI(), doneSheet);
      render(<SessionBar />);

      expect(screen.getByText('1 of 2 done · 1 skipped · 6th time')).toBeInTheDocument();
    });

    it('"End routine only" closes the sheet, and the workout carries on', () => {
      const appState = baseAppState({ routineRun: run });
      useAppState.mockReturnValue(appState);
      const ui = baseUI();
      mockUI(ui, doneSheet);
      render(<SessionBar />);

      fireEvent.click(screen.getByRole('button', { name: 'End routine only' }));

      expect(appState.endRoutine).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(endWorkout).not.toHaveBeenCalled();
      expect(tryForceUpdate).not.toHaveBeenCalled();
      expect(ui.showToast).not.toHaveBeenCalled();
      expect(screen.getByText(/Workout in progress/)).toBeInTheDocument();
    });

    // Nate, 2027-01-01: finishing a whole program has a page of its own, whichever way the last routine ends.
    describe('that finishes its program', () => {
      beforeEach(() => {
        mockProgram = { programId: 1, name: 'Strong Base', done: 12, total: 12, finished: true };
      });
      afterEach(() => {
        mockProgram = null;
      });
      const open = () => {
        const appState = baseAppState({ routineRun: run });
        useAppState.mockReturnValue(appState);
        const ui = baseUI();
        mockUI(ui, doneSheet);
        render(<SessionBar />);
        return { appState, ui };
      };

      it('asks with the ordinary card, and the page comes once it has ended', async () => {
        const { ui } = open();
        expect(screen.getByRole('dialog')).toHaveTextContent(/12sets.*Strong Base12 of 12 done/);
        fireEvent.click(screen.getByRole('button', { name: 'End routine & workout' }));
        await waitFor(() => expect(endWorkout).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('dialog', { name: 'Program finished' })).toHaveTextContent('Nate Strong BaseDone');
        // The update and the rating ask wait for it to close.
        expect(tryForceUpdate).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(tryForceUpdate).toHaveBeenCalledTimes(1);
        expect(ui.showToast).not.toHaveBeenCalled();
      });

      it('comes with the workout carrying on too, which nothing then interrupts', () => {
        const { appState } = open();
        fireEvent.click(screen.getByRole('button', { name: 'End routine only' }));
        expect(appState.endRoutine).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('dialog', { name: 'Program finished' })).toHaveTextContent('goes on');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(endWorkout).not.toHaveBeenCalled();
        expect(tryForceUpdate).not.toHaveBeenCalled();
      });
    });

    // The card was on the question, so nothing follows it, however the workout began (a run from an
    // older build says nothing about that).
    it.each([
      ['a workout that was only the routine', true],
      ['a workout that held more', undefined],
    ])('"End routine & workout" on %s closes with nothing after it', async (_, freshWorkout) => {
      useAppState.mockReturnValue(baseAppState({ routineRun: { ...run, freshWorkout } }));
      const ui = baseUI();
      mockUI(ui, doneSheet);
      render(<SessionBar />);

      fireEvent.click(screen.getByRole('button', { name: 'End routine & workout' }));

      await waitFor(() => expect(endWorkout).toHaveBeenCalledWith(7, expect.any(String)));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(ui.showToast).toHaveBeenCalledWith('Workout saved to History');
      expect(tryForceUpdate).toHaveBeenCalled();
    });

    // A one-person household is still asked who else trains with them, on "Workout done", as after
    // any workout.
    it('asks a one-person household who else trains, on "Workout done"', async () => {
      useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }], account: { id: 1 }, refreshPeople: vi.fn() });
      useAppState.mockReturnValue(baseAppState({ routineRun: { ...run, freshWorkout: true } }));
      mockUI(baseUI(), doneSheet);
      render(<SessionBar />);

      fireEvent.click(screen.getByRole('button', { name: 'End routine & workout' }));

      const dialog = await screen.findByRole('dialog', { name: 'Workout done' });
      expect(within(dialog).getByText('Who else trains with you?')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('names new records as quiet lines under the card', () => {
      useAppState.mockReturnValue(baseAppState({ routineRun: { ...run, freshWorkout: true } }));
      mockUI(baseUI(), doneSheet);
      workoutRecords.mockReturnValue(['Bench Press']);
      render(<SessionBar />);

      const dialog = screen.getByRole('dialog', { name: 'End Push Day?' });
      expect(within(screen.getByRole('list', { name: 'New records' })).getByText('New best on Bench Press')).toBeInTheDocument();
      expect(dialog.querySelector('.brand-card')).not.toBeNull();
    });
  });

  // End workout on the bar while a routine runs asks the routine's question (Nate, 2026-12-06): it
  // used to end the routine silently, with nothing to show what was done.
  it('End workout during a routine asks the routine\'s question', () => {
    useRunningRoutine.mockReturnValue(pushDayRun);
    render(<SessionBar />);

    fireEvent.click(screen.getByRole('button', { name: 'End workout' }));

    const dialog = screen.getByRole('dialog', { name: 'End Push Day?' });
    expect(within(dialog).getByText('2 of 3 done · 1 skipped')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'End routine & workout' })).toBeInTheDocument();
  });

  // A routine started with nothing logged yet has no workout to end: only the routine can go.
  it('offers only the routine when there is no workout, and is not closed for it', () => {
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    openRoutineSheet();
    render(<SessionBar />);

    const dialog = screen.getByRole('dialog', { name: 'End Push Day?' });
    const sheet = within(dialog);
    expect(dialog.querySelector('.brand-card')).toBeNull();
    expect(sheet.queryByText('Your workout keeps going until you end it.')).not.toBeInTheDocument();
    expect(sheet.queryByRole('button', { name: 'End routine & workout' })).not.toBeInTheDocument();
    expect(sheet.queryByRole('button', { name: 'End routine only' })).not.toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'End routine' })).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Back to routine' })).toBeInTheDocument();
  });

  // Unlike the workout's own question, the routine's survives the workout ending elsewhere: it
  // simply stops offering to end it.
  it('stays open when the workout ends elsewhere, without the workout choice', () => {
    openRoutineSheet();
    const { rerender } = render(<SessionBar />);
    expect(screen.getByRole('button', { name: 'End routine & workout' })).toBeInTheDocument();

    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    rerender(<SessionBar />);

    expect(screen.getByRole('dialog', { name: 'End Push Day?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End routine & workout' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End routine' })).toBeInTheDocument();
  });
});

// Phase 4 (Nate, Dec 7): while a timed routine plays, the session bar becomes the playing bar -- the
// same fixed box, same reservation -- whoever is on screen, with no rest readout and no End workout.
describe('the playing bar', () => {
  const STEPS = [
    { stepId: 1, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, targets: { 7: { weight: 50, unit: 'lb', reps: 10 } } },
    { stepId: 2, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null, targets: {} },
  ];
  function playing(overrides = {}) {
    const now = Date.now();
    return {
      run: {
        v: 1,
        key: 'g',
        routineName: 'Intervals',
        steps: STEPS,
        people: [{ personId: 7, runKey: 'k', from: 0, to: null }],
        seg: 1,
        segStartedAt: now - 18_000,
        pausedAt: null,
        extra: 0,
        results: {},
        status: 'playing',
        endedAt: null,
        ...overrides,
      },
      isPlaying: overrides.status !== 'review',
      inReview: overrides.status === 'review',
      openPlayer: vi.fn(),
      togglePause: vi.fn(),
      end: vi.fn(),
    };
  }

  it('shows the step and its time left in place of the session, and opens the player on a tap', () => {
    mockTimedPlay = playing();
    useUI.mockImplementation(function useMockUI() {
      const [endSheet, setEndSheet] = useState(null);
      return { endSheet, setEndSheet, ...baseUI({ restTimers: restTimer({ elapsed: 30 }) }) };
    });
    render(<SessionBar />);

    const bar = screen.getByRole('region', { name: 'Routine playing' });
    expect(within(bar).getByText('Row')).toBeInTheDocument();
    expect(within(bar).getByText('Next: Plank')).toBeInTheDocument();
    expect(within(bar).getByText('0:42')).toBeInTheDocument();
    expect(within(bar).getByText('left')).toBeInTheDocument();
    expect(screen.queryByText(/Workout in progress/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End workout' })).not.toBeInTheDocument();
    expect(restReadout()).not.toBeInTheDocument();
    // The slim bar is the session bar's height (Duet loop 4), so it reserves the same space.
    expect(document.documentElement.style.getPropertyValue('--bottom-bar-height')).toBe('var(--session-bar-height)');

    fireEvent.click(within(bar).getByRole('button', { name: /Open player/ }));
    expect(mockTimedPlay.openPlayer).toHaveBeenCalled();
    fireEvent.click(within(bar).getByRole('button', { name: 'Pause' }));
    expect(mockTimedPlay.togglePause).toHaveBeenCalled();
  });

  it('has nothing to tap but the way back while the player is locked', () => {
    mockTimedPlay = playing({ locked: true });
    render(<SessionBar />);
    const bar = screen.getByRole('region', { name: 'Routine playing' });
    expect(within(bar).queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Controls locked. Open player' }));
    expect(mockTimedPlay.openPlayer).toHaveBeenCalled();
  });

  // Nate, 2027-01-01: on anybody else's page the bar says whose routine it is, or its Done reads as your own.
  it("says whose it is on another person's page", () => {
    useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Ben' }, { id: 9, name: 'Ana' }], account: { id: 1 } });
    const people = [{ personId: 8, runKey: 'k', from: 0, to: null }, { personId: 9, runKey: 'l', from: 0, to: null }];
    mockTimedPlay = playing({ people });
    const { unmount } = render(<SessionBar />);
    const bar = screen.getByRole('region', { name: 'Routine playing' });
    expect(within(bar).getByText('Ben and Ana · Next: Plank')).toBeInTheDocument();
    expect(within(bar).getByText('B')).toHaveClass('person-circle');
    unmount();

    mockTimedPlay = playing({ people: [...people, { personId: 7, runKey: 'm', from: 0, to: null }] });
    render(<SessionBar />);
    expect(screen.getByText('Next: Plank')).toBeInTheDocument();
    expect(screen.queryByText('B')).toBeNull();
  });

  // No handle and no tray any more (Duet loop 4): the step, the next one and the time are on the
  // bar, and everything else is in the player.
  it('shows even with no live workout, with no tray to open', () => {
    mockTimedPlay = playing();
    useLiveSession.mockReturnValue({ session: null, refetch: vi.fn() });
    render(<SessionBar />);

    const bar = screen.getByRole('region', { name: 'Routine playing' });
    expect(within(bar).getByText('Row')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show more|Show less/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'End routine' })).toBeNull();
  });

  // The one button says what the moment needs (the player hand-off).
  it('is Done on an Until done step alone, and "1 of 2" for a family until both check in', () => {
    mockTimedPlay = { ...playing({ seg: 2, segStartedAt: Date.now() - 5000 }), done: vi.fn(), skip: vi.fn() };
    const { unmount } = render(<SessionBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(mockTimedPlay.done).toHaveBeenCalled();
    unmount();

    mockTimedPlay = {
      ...playing({
        seg: 2,
        segStartedAt: Date.now() - 5000,
        people: [
          { personId: 7, runKey: 'k', from: 0, to: null },
          { personId: 8, runKey: 'j', from: 0, to: null },
        ],
        checks: [7],
      }),
      done: vi.fn(),
      toggleCheck: vi.fn(),
    };
    render(<SessionBar />);
    // "1 of 2" opens a sheet with each person's check and nothing else.
    fireEvent.click(screen.getByRole('button', { name: '1 of 2 done. Show checks' }));
    const checks = screen.getByRole('list', { name: 'Checks' });
    expect(within(checks).getAllByRole('button')).toHaveLength(2);
    expect(within(checks).getByRole('button', { name: /done$/, pressed: true })).toBeInTheDocument();
    fireEvent.click(within(checks).getByRole('button', { name: /done$/, pressed: false }));
    expect(mockTimedPlay.toggleCheck).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '1 of 2 done. Hide checks' }));
    expect(screen.queryByRole('list', { name: 'Checks' })).toBeNull();
  });

  it('says a finished run waits for its review', () => {
    mockTimedPlay = playing({ status: 'review', endedAt: Date.parse('2026-12-07T18:20:00'), finished: true });
    const { unmount } = render(<SessionBar />);

    // The name, and the state on the line under it, which a long name cannot cut off (Dec 13).
    expect(screen.getByText('Intervals', { exact: true })).toBeInTheDocument();
    expect(screen.getByText(/^Finished .* · not saved yet$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(mockTimedPlay.openPlayer).toHaveBeenCalled();
    unmount();

    // Ended early, it did not finish (Duet, Dec 11).
    mockTimedPlay = playing({ status: 'review', endedAt: Date.parse('2026-12-07T18:20:00') });
    render(<SessionBar />);
    expect(screen.getByText(/^Ended .* · not saved yet$/)).toBeInTheDocument();
  });

  // A phone following someone else's run (phase 6): every control is the starter's, so the bar has
  // no button and no check-ins (Duet, Dec 16: its Pause did nothing). Leave is in the player (Duet
  // loop 4), and the bar opens it.
  it('on a following phone, has no button and no checks, and opens the player', () => {
    mockTimedPlay = {
      ...playing({
        seg: 2,
        segStartedAt: Date.now() - 5000,
        people: [
          { personId: 7, runKey: 'k', from: 0, to: null },
          { personId: 8, runKey: 'j', from: 0, to: null },
        ],
      }),
      following: true,
      leave: vi.fn(),
      done: vi.fn(),
    };
    render(<SessionBar />);

    const bar = screen.getByRole('region', { name: 'Routine playing' });
    for (const name of ['Pause', 'Resume', 'Done', 'Next', 'Start']) {
      expect(within(bar).queryByRole('button', { name })).toBeNull();
    }
    expect(within(bar).queryByRole('button', { name: /Show checks/ })).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'Leave' })).toBeNull();
    fireEvent.click(within(bar).getByRole('button', { name: /Open player/ }));
    expect(mockTimedPlay.openPlayer).toHaveBeenCalled();
  });
});
