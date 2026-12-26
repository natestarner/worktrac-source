import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import LogSwapSheet, { topSetLastTime } from './LogSwapSheet';

const BENCH = { id: 1, name: 'Bench Press', trackingType: 'strength', primaryMuscles: ['chest'], secondaryMuscles: [] };
const DB = { id: 2, name: 'Dumbbell Bench Press', trackingType: 'strength', primaryMuscles: ['chest'], secondaryMuscles: [] };
const FLY = { id: 3, name: 'Cable Fly', trackingType: 'strength', primaryMuscles: ['chest'], secondaryMuscles: [] };
const step = { id: 31, exerciseId: 1, exerciseName: 'Bench Press', trackingType: 'strength', alternatives: [{ exerciseId: 2, exerciseName: 'Dumbbell Bench Press', trackingType: 'strength', note: 'No spotter' }] };
const set = (weight, reps, unit = 'lb') => ({ weight, reps, unit });
const history = [
  { id: 9, entries: [{ exerciseId: 2, sets: [set(10, 1)] }] },
  { id: 8, entries: [{ exerciseId: 2, sets: [set(45, 12), set(50, 10), set(50, 8)] }] },
];

function open(props) {
  const onDone = vi.fn();
  const onClose = vi.fn();
  render(<LogSwapSheet step={step} exercises={[BENCH, DB, FLY]} history={history} liveSessionId={9} setsToday={2} onDone={onDone} onClose={onClose} {...props} />);
  return { onDone, onClose };
}

it('says what you did last time, and that today’s sets stay', () => {
  open();
  expect(screen.getByRole('dialog', { name: 'Swap Bench Press' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Dumbbell Bench Press/ })).toHaveTextContent('Last time 50 lb × 10');
  expect(screen.getByText('Your 2 sets of Bench Press stay.')).toBeInTheDocument();
});

it('changes nothing until Done, and is just for today unless kept', () => {
  const { onDone } = open();
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Dumbbell Bench Press/ }));
  expect(onDone).not.toHaveBeenCalled();
  expect(screen.getByText('Just today. Next time, this routine starts with Bench Press.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledWith({ exerciseId: 2, exerciseName: 'Dumbbell Bench Press', trackingType: 'strength' }, false);
});

it('takes any other exercise, and keeps it', () => {
  const { onDone } = open({ setsToday: 0 });
  expect(screen.queryByText(/stay/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Something else' }));
  fireEvent.click(screen.getByRole('button', { name: /Cable Fly/ }));
  fireEvent.click(screen.getByRole('switch', { name: 'Keep for next time' }));
  expect(screen.getByText('Next time, this routine starts with Cable Fly.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledWith({ exerciseId: 3, exerciseName: 'Cable Fly', trackingType: 'strength' }, true);
});

it('compares weights in one unit', () => {
  expect(topSetLastTime([{ id: 1, entries: [{ exerciseId: 2, sets: [set(50, 5, 'lb'), set(40, 5, 'kg')] }] }], 2)).toMatchObject({ unit: 'kg' });
  expect(topSetLastTime([], 2)).toBeNull();
});
