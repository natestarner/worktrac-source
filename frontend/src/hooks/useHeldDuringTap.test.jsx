import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useHeldDuringTap } from './useHeldDuringTap';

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
