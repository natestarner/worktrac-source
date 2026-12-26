import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RoutineBar from './RoutineBar';
import { useAppState } from '../../context/AppStateContext';

vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => ({ canWritePerson: () => true, readOnlyMessage: () => '' }),
}));

const nextExerciseInRoutine = vi.fn();
const setLastLogPath = vi.fn();

const run = {
  routine: { id: 9, name: 'Push Day', exercises: ['Bench Press', 'Overhead Press', 'Dips'].map((exerciseName, i) => ({ exerciseId: i + 1, exerciseName })) },
  index: 0,
  progress: { done: [true, false, false], skipped: [false, false, false], nextIndex: 1, sets: [{ logged: 1, of: null }, { logged: 0, of: null }, { logged: 0, of: null }] },
  catalog: [],
};
const lastStep = { ...run, index: 2, progress: { ...run.progress, done: [true, true, true], nextIndex: null } };

function Where() {
  return <output>{useLocation().pathname}</output>;
}

function renderBar(props = {}, at = '/app/log/exercise/1') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <RoutineBar run={run} rest={null} personId={7} onFinish={vi.fn()} onEndWorkout={vi.fn()} {...props} />
      <Where />
    </MemoryRouter>,
  );
}
const where = () => screen.getByRole('status').textContent;
const next = () => screen.getByRole('button', { name: 'Next exercise' });
const open = () => screen.getByRole('button', { name: 'Open this exercise' });

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  useAppState.mockReturnValue({ nextExerciseInRoutine, setLastLogPath });
});

describe('RoutineBar', () => {
  it('says where the routine is and what is next', () => {
    renderBar();
    expect(open()).toHaveAccessibleDescription('Bench Press Push Day · 1 of 3 · Next: Overhead Press');
    expect(screen.queryByRole('img', { name: /^Rest / })).not.toBeInTheDocument();
  });

  it('shows the rest, and how far over it has run', () => {
    renderBar({ rest: { elapsed: 112, over: 22, label: 'Rest 1:52 of 1:30' } });
    expect(screen.getByRole('img', { name: 'Rest 1:52 of 1:30' })).toHaveTextContent('1:520:22 over');
  });

  it('Next opens the next exercise on Log', () => {
    renderBar();
    fireEvent.click(next());
    expect(nextExerciseInRoutine).toHaveBeenCalledWith(1);
    expect(where()).toBe('/app/log/exercise/2');
  });

  // As the timed player's button does: it moves the routine, not the person.
  it('Next on another tab stays there, and Log opens on the new exercise', () => {
    renderBar({}, '/app/history');
    fireEvent.click(next());
    expect(nextExerciseInRoutine).toHaveBeenCalledWith(1);
    expect(setLastLogPath).toHaveBeenCalledWith('/app/log/exercise/2');
    expect(where()).toBe('/app/history');
  });

  it('takes a double tap on Next as one', () => {
    renderBar({}, '/app/history');
    fireEvent.click(next(), { detail: 1 });
    fireEvent.click(next(), { detail: 2 });
    expect(nextExerciseInRoutine).toHaveBeenCalledTimes(1);
  });

  it('says Last one until everything is done, then All done', () => {
    const { unmount } = renderBar({ run: { ...lastStep, progress: { ...lastStep.progress, done: [true, true, false] } } });
    expect(open()).toHaveAccessibleDescription('Dips Push Day · 3 of 3 · Last one');
    expect(screen.getByRole('button', { name: 'Finish routine' })).not.toHaveClass('routine-bar-next--done');
    unmount();
    renderBar({ run: lastStep });
    expect(open()).toHaveAccessibleDescription('Dips Push Day · 3 of 3 · All done');
    // One button, not two that ask the same thing.
    expect(screen.queryByRole('button', { name: 'End workout' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish routine' })).toHaveClass('routine-bar-next--done');
  });

  // Nate, 2.4 regression: "Light up Next when you're done". Only a planned number of sets says so.
  it('lights Next once every set planned for the step is in', () => {
    const at = (logged, of) => ({ ...run, progress: { ...run.progress, done: [of == null || logged >= of, false, false], sets: [{ logged, of }, ...run.progress.sets.slice(1)] } });
    const next = () => screen.getByRole('button', { name: 'Next exercise' });
    const { unmount } = renderBar({ run: at(2, 3) });
    expect(next()).not.toHaveClass('routine-bar-next--ready');
    unmount();
    const full = renderBar({ run: at(3, 3) });
    expect(next()).toHaveClass('routine-bar-next--ready');
    full.unmount();
    renderBar({ run: at(1, null) });
    expect(next()).not.toHaveClass('routine-bar-next--ready');
  });

  it('Finish asks, and moves nothing', () => {
    const onFinish = vi.fn();
    renderBar({ run: lastStep, onFinish });
    fireEvent.click(screen.getByRole('button', { name: 'Finish routine' }));
    expect(onFinish).toHaveBeenCalled();
    expect(nextExerciseInRoutine).not.toHaveBeenCalled();
  });

  it('opens the routine\'s exercise from another tab, and by swiping up', () => {
    renderBar({}, '/app/history');
    fireEvent.click(open());
    expect(where()).toBe('/app/log/exercise/1');
  });

  it('opens it by a swipe up too', () => {
    renderBar({}, '/app/history');
    fireEvent.pointerDown(open(), { clientY: 100 });
    fireEvent.pointerUp(open(), { clientY: 60 });
    expect(where()).toBe('/app/log/exercise/1');
  });

  it('goes back to the top when that exercise is already open', () => {
    renderBar();
    fireEvent.click(open());
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(where()).toBe('/app/log/exercise/1');
  });

  it('has no End workout before there is a workout', () => {
    renderBar({ onEndWorkout: null });
    expect(screen.queryByRole('button', { name: 'End workout' })).not.toBeInTheDocument();
  });
});
