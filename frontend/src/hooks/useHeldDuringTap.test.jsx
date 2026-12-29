import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useHeldDuringAnyTap, useHeldDuringTap } from './useHeldDuringTap';

function Form() {
  const [reps, setReps] = useState('');
  const { shown, hold } = useHeldDuringTap(reps === '12' ? 'This would be a PR' : null);
  return (
    <div>
      <input aria-label="Reps" onBlur={(e) => setReps(e.target.value)} />
      {shown && <p>{shown}</p>}
      <button type="button" onPointerDown={hold}>Log set</button>
    </div>
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('lets a line that a typed number brings in wait until the tap that committed it is over', () => {
  render(<Form />);
  const box = screen.getByLabelText('Reps');
  fireEvent.change(box, { target: { value: '12' } });
  fireEvent.pointerDown(screen.getByRole('button'));
  fireEvent.blur(box);
  expect(screen.queryByText('This would be a PR')).toBeNull();
  fireEvent.pointerUp(window);
  expect(screen.queryByText('This would be a PR')).toBeNull(); // the click comes after this
  act(() => vi.advanceTimersByTime(400));
  expect(screen.getByText('This would be a PR')).toBeInTheDocument();
});

function Note() {
  const [note, setNote] = useState('Whole numbers only');
  const shown = useHeldDuringAnyTap(note);
  return (
    <div>
      <input aria-label="Reps" onBlur={() => setNote(null)} />
      {shown && <p>{shown}</p>}
      <button type="button">Log set</button>
    </div>
  );
}

it('keeps a line that goes as its box is left until a tap anywhere is over', () => {
  render(<Note />);
  fireEvent.pointerDown(screen.getByRole('button'));
  fireEvent.blur(screen.getByLabelText('Reps'));
  fireEvent.pointerUp(window);
  expect(screen.getByText('Whole numbers only')).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(400));
  expect(screen.queryByText('Whole numbers only')).toBeNull();
});

it('keeps it through a second press that comes before the first is over', () => {
  render(<Note />);
  const button = screen.getByRole('button');
  fireEvent.pointerDown(button);
  fireEvent.blur(screen.getByLabelText('Reps'));
  fireEvent.pointerUp(window);
  act(() => vi.advanceTimersByTime(200));
  fireEvent.pointerDown(button);
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByText('Whole numbers only')).toBeInTheDocument();
  fireEvent.pointerUp(window);
  act(() => vi.advanceTimersByTime(400));
  expect(screen.queryByText('Whole numbers only')).toBeNull();
});
