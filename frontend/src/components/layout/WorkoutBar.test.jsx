import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WorkoutBar from './WorkoutBar';
import { useLastExercise } from '../../hooks/useLastExercise';

vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ setLastLogPath: vi.fn() }) }));
vi.mock('../../hooks/useLastExercise', () => ({ useLastExercise: vi.fn() }));
let canWrite = true;
vi.mock('../../hooks/useAccountAccess', () => ({
  useAccountAccess: () => ({ canWritePerson: () => canWrite, readOnlyMessage: () => 'Only Nate can change this.' }),
}));

const startedAt = (() => {
  const d = new Date();
  d.setHours(8, 54, 0, 0);
  return d.toISOString();
})();
const bench = { exerciseId: 1, exerciseName: 'Bench Press', sets: 2, exercise: { id: 1, name: 'Bench Press' } };

function Where() {
  return <output>{useLocation().pathname}</output>;
}
function renderBar(props = {}, at = '/app/history') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <WorkoutBar personId={7} session={{ id: 5, startedAt }} rest={null} onEnd={vi.fn()} {...props} />
      <Where />
    </MemoryRouter>,
  );
}
const where = () => screen.getByRole('status').textContent;
const open = () => screen.getByRole('button', { name: 'Open this exercise' });

beforeEach(() => {
  vi.clearAllMocks();
  canWrite = true;
  window.scrollTo = vi.fn();
  useLastExercise.mockReturnValue(bench);
});

describe('WorkoutBar', () => {
  it('says what was logged last, how many sets, and since when', () => {
    renderBar();
    expect(open()).toHaveAccessibleDescription(/^Bench Press 2 sets · since 8:54\sAM$/);
    expect(screen.queryByRole('img', { name: /^Rest / })).not.toBeInTheDocument();
  });

  it('counts one set as one, and leaves out a time it does not have', () => {
    useLastExercise.mockReturnValue({ ...bench, sets: 1 });
    renderBar({ session: { id: null } });
    expect(open()).toHaveAccessibleDescription('Bench Press 1 set');
  });

  // A note opens a workout before any set.
  it('has nothing to open before the first set', () => {
    useLastExercise.mockReturnValue(null);
    renderBar();
    expect(screen.getByText('Workout in progress')).toBeInTheDocument();
    expect(screen.getByText(/^Started 8:54\sAM$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open this exercise' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End workout' })).toBeInTheDocument();
  });

  it('shows the rest, and how far over it has run', () => {
    const { rerender } = renderBar({ rest: { elapsed: 10, over: 0, label: 'Rest 0:10' } });
    expect(screen.getByRole('img', { name: 'Rest 0:10' })).toHaveTextContent('0:10rest');
    rerender(<MemoryRouter><WorkoutBar personId={7} session={{ id: 5, startedAt }} rest={{ elapsed: 112, over: 22, label: 'Rest 1:52, 0:22 past target' }} onEnd={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('img', { name: 'Rest 1:52, 0:22 past target' })).toHaveTextContent('1:520:22 over');
  });

  it('opens the exercise from another tab, and goes to its top when already there', () => {
    renderBar();
    fireEvent.click(open());
    expect(where()).toBe('/app/log/exercise/1');
    fireEvent.click(open());
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(where()).toBe('/app/log/exercise/1');
  });

  it('ends the workout, unless it is someone else’s', () => {
    const onEnd = vi.fn();
    renderBar({ onEnd });
    const end = screen.getByRole('button', { name: 'End workout' });
    expect(end).toHaveTextContent('End workout'); // a phone hides the second word
    fireEvent.click(end);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('will not end a workout for a member who can only look', () => {
    canWrite = false;
    renderBar();
    expect(screen.getByRole('button', { name: 'End workout' })).toBeDisabled();
    fireEvent.click(open());
    expect(where()).toBe('/app/log/exercise/1');
  });

  it('says warming up until there is a set to count', () => {
    useLastExercise.mockReturnValue({ ...bench, sets: 0 });
    renderBar();
    expect(screen.getByText('Warming up')).toBeInTheDocument();
  });
});
