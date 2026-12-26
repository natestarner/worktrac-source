import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import PersonSheet from './PersonSheet';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { createRun, skip, viewOf } from '../../utils/timedPlay';

vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: vi.fn() }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));
vi.mock('./playPeople', () => ({ usePlayPeople: () => (id) => ({ id, name: { 7: 'Nate', 8: 'Max' }[id], color: '#123' }) }));
vi.mock('../shared/PersonCircle', () => ({ default: () => null }));
const join = vi.fn();
let mockCanJoin = [];
vi.mock('./useJoinRun', () => ({ useJoinRun: () => join, useCanJoin: () => mockCanJoin }));

const T0 = 1_700_000_000_000;
const KNEE = { exerciseId: 2, exerciseName: 'Knee Push-up', trackingType: 'strength' };
let play;
const onClose = vi.fn();

function open({ people = [7, 8], personId = 8 } = {}) {
  const run = skip(
    createRun({
      key: 'g', routineId: 5, now: T0, people: people.map((id) => ({ personId: id, runKey: `k${id}` })),
      steps: [{ stepId: 1, exerciseId: 1, exerciseName: 'Push-up', trackingType: 'strength', stepMode: 'until_done', durationSeconds: null, restAfterSeconds: 0, alternatives: [KNEE], targets: { 8: { weight: 0, unit: 'lb', reps: 10 } } }],
    }),
    T0 + 1000,
  );
  play = { run, swap: vi.fn(), toggleCheck: vi.fn(), removePerson: vi.fn() };
  useTimedPlay.mockReturnValue(play);
  render(<PersonSheet personId={personId} index={0} view={viewOf(run, T0 + 2000)} together={people.length > 1} onClose={onClose} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCanJoin = [];
});

it('swaps their exercise in one tap, and closes', () => {
  open();
  expect(screen.getByRole('button', { name: /^Push-up/ })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: /^Knee Push-up/ }));
  expect(play.swap).toHaveBeenCalledWith(8, 0, expect.objectContaining(KNEE));
  expect(onClose).toHaveBeenCalled();
});

it('marks them done and drops them out', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Mark Max done' }));
  expect(play.toggleCheck).toHaveBeenCalledWith(8);
  fireEvent.click(screen.getByRole('button', { name: 'Drop out' }));
  expect(play.removePerson).toHaveBeenCalledWith(8);
});

it('brings somebody else in', () => {
  mockCanJoin = [{ id: 9, name: 'Lily' }];
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Add someone' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bring Lily in' }));
  expect(join).toHaveBeenCalledWith(9);
});

it('on your own is only the swap', () => {
  open({ people: [7], personId: 7 });
  expect(screen.getByRole('dialog', { name: 'Swap Push-up' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /done|Drop out|Add someone/ })).toBeNull();
});
