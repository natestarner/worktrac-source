import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TimedPlayer from './TimedPlayer';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useExercises } from '../../hooks/useExercises';

// The player screen (phase 4): what it draws for each moment of a run, and which control does what.
// The run's own rules are timedPlay.test.js's; the provider's TimedPlayContext.test.jsx's.

vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn(), usePlayClock: () => Date.now() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: vi.fn() }));
vi.mock('./TimedReview', () => ({ default: () => <section aria-label="Routine review" /> }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => true }) }));

const STEPS = [
  { stepId: 1, exerciseId: 21, exerciseName: 'Row', stepMode: 'countdown', durationSeconds: 60, restAfterSeconds: 30, note: 'Easy pace', targets: { 7: { weight: 50, unit: 'lb', reps: 10 }, 8: { weight: 30, unit: 'lb', reps: 10 } } },
  { stepId: 2, exerciseId: 22, exerciseName: 'Plank', stepMode: 'until_done', durationSeconds: null, targets: {} },
];

let play;
const openConfirm = vi.fn();
const endRoutineFor = vi.fn();

function runAt(seg, elapsedMs, overrides = {}) {
  const now = Date.now();
  return {
    v: 1,
    key: 'g',
    routineName: 'Intervals',
    startedAt: now - 100_000,
    steps: STEPS,
    people: [{ personId: 7, runKey: 'k7', from: 0, to: null }],
    seg,
    segStartedAt: now - elapsedMs,
    pausedAt: null,
    extra: 0,
    results: {},
    status: 'playing',
    endedAt: null,
    ...overrides,
  };
}

function setRun(run) {
  play = {
    ready: true,
    run,
    isPlaying: run?.status === 'playing',
    inReview: run?.status === 'review',
    done: vi.fn(),
    skip: vi.fn(),
    back: vi.fn(),
    togglePause: vi.fn(),
    addTime: vi.fn(),
    end: vi.fn(),
    clear: vi.fn(),
    addPerson: vi.fn(),
    removePerson: vi.fn(),
  };
  useTimedPlay.mockReturnValue(play);
}

function mount() {
  return render(
    <MemoryRouter initialEntries={['/app/log', '/app/play']} initialIndex={1}>
      <Routes>
        <Route path="/app/play" element={<TimedPlayer />} />
        <Route path="/app/log" element={<p>Log page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ people: [{ id: 7, name: 'Nate' }, { id: 8, name: 'Max' }] });
  useAppState.mockReturnValue({ endRoutineFor, startRoutine: vi.fn(), activeRoutinesByPerson: {} });
  useUI.mockReturnValue({ openConfirm });
  useExercises.mockReturnValue({ exercises: [] });
});

describe('TimedPlayer', () => {
  it('counts a Countdown down, with its target and note, and what is next', () => {
    setRun(runAt(1, 18_000));
    mount();

    expect(screen.getByRole('heading', { name: 'Row' })).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('0:42');
    expect(screen.getByText('of 1:00')).toBeInTheDocument();
    expect(screen.getByText('50 lb × 10')).toBeInTheDocument();
    expect(screen.getByText('Easy pace')).toBeInTheDocument();
    expect(screen.getByText('Plank')).toBeInTheDocument();
    // A timed step's next bar skips there (Nate, Dec 7: it says where the tap goes).
    fireEvent.click(screen.getByRole('button', { name: 'Skip to Plank' }));
    expect(play.skip).toHaveBeenCalled();
    expect(play.done).not.toHaveBeenCalled();
  });

  it('counts an Until done step up and waits for Done; +30s has nothing to move there', () => {
    setRun(runAt(3, 65_000));
    mount();

    expect(screen.getByRole('timer')).toHaveTextContent('1:05');
    expect(screen.getByText('Until done')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add time, 30 seconds' })).toBeDisabled();
    // The Done names what it finishes: here the last step, so the routine.
    fireEvent.click(screen.getByRole('button', { name: 'Done Finish routine' }));
    expect(play.done).toHaveBeenCalled();
    expect(play.skip).not.toHaveBeenCalled();
  });

  it("an Until done step's Done says where it goes next", () => {
    const steps = [STEPS[1], STEPS[0]];
    setRun(runAt(1, 5_000, { steps }));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Done, continue to Row' }));
    expect(play.done).toHaveBeenCalled();
  });

  // Nate, Dec 7: the get-ready has no targets; a step's are shown on the step itself.
  it('shows no targets while getting ready, and starts the first step from the next bar', () => {
    setRun(runAt(0, 2_000));
    mount();

    expect(screen.getByRole('heading', { name: 'Get ready' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Targets' })).toBeNull();
    expect(screen.queryByText('50 lb × 10')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start now Row' }));
    expect(play.skip).toHaveBeenCalled();
  });

  it('leaves out anyone with no target, and shows no list when nobody has one', () => {
    const people = [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }];
    const steps = [{ ...STEPS[0], targets: { 7: { weight: 50, unit: 'lb', reps: 10 } } }, STEPS[1]];
    setRun(runAt(1, 1_000, { people, steps }));
    const { unmount } = mount();
    expect(screen.getByText('Nate')).toBeInTheDocument();
    expect(screen.queryByText('Max')).toBeNull();
    expect(screen.queryByText(/no target/i)).toBeNull();
    unmount();

    setRun(runAt(3, 1_000, { people }));
    mount();
    expect(screen.queryByRole('list', { name: 'Targets' })).toBeNull();
  });

  it("asks who's working out from the people button in a family run", () => {
    setRun(runAt(1, 1_000, { people: [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }] }));
    mount();

    fireEvent.click(screen.getByRole('button', { name: "Who's working out" }));
    expect(screen.getByRole('dialog', { name: "Who's working out?" })).toBeInTheDocument();
  });

  it("shows each person's own target under their name in a family run", () => {
    setRun(runAt(1, 1_000, { people: [{ personId: 7, runKey: 'k7', from: 0, to: null }, { personId: 8, runKey: 'k8', from: 0, to: null }] }));
    mount();

    expect(screen.getByText('Nate')).toBeInTheDocument();
    expect(screen.getByText('50 lb × 10')).toBeInTheDocument();
    expect(screen.getByText('Max')).toBeInTheDocument();
    expect(screen.getByText('30 lb × 10')).toBeInTheDocument();
  });

  it('pauses, skips, goes back and adds time through the run', () => {
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add time, 30 seconds' }));
    expect(play.togglePause).toHaveBeenCalled();
    expect(play.skip).toHaveBeenCalled();
    expect(play.back).toHaveBeenCalled();
    expect(play.addTime).toHaveBeenCalled();
  });

  it('asks once before ending', () => {
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(play.end).not.toHaveBeenCalled();
    const [, onConfirm, options] = openConfirm.mock.calls[0];
    expect(options).toMatchObject({ title: 'End Intervals?', confirmLabel: 'End' });
    onConfirm();
    expect(play.end).toHaveBeenCalled();
  });

  it('locks to one control that has to be held', () => {
    vi.useFakeTimers();
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Lock controls' }));
    expect(screen.queryByRole('button', { name: 'Skip step' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'End' })).toBeNull();

    const unlock = screen.getByRole('button', { name: 'Hold to unlock' });
    fireEvent.pointerDown(unlock);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.pointerUp(unlock);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole('button', { name: 'Skip step' })).toBeNull();

    fireEvent.pointerDown(unlock);
    act(() => vi.advanceTimersByTime(900));
    expect(screen.getByRole('button', { name: 'Skip step' })).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('minimizes back to where it was opened from, leaving the run playing', () => {
    setRun(runAt(1, 1_000));
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Minimize player' }));
    expect(screen.getByText('Log page')).toBeInTheDocument();
    expect(play.end).not.toHaveBeenCalled();
  });

  it('goes to the Log page when nothing is playing', () => {
    setRun(null);
    mount();
    expect(screen.getByText('Log page')).toBeInTheDocument();
  });

  it('shows the review once the run is over', () => {
    setRun(runAt(4, 0, { status: 'review', endedAt: Date.now() }));
    mount();
    expect(screen.getByRole('region', { name: 'Routine review' })).toBeInTheDocument();
  });
});
