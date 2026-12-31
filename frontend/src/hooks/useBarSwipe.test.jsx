import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useBarSwipe } from './useBarSwipe';

function Bar({ onUp, onTap }) {
  return <div data-testid="bar" onClick={onTap} {...useBarSwipe({ onUp })} />;
}

// Both opened the player, so Minimize only went back to the first of the two.
it('a swipe with the mouse is not a tap on the bar too', () => {
  const onUp = vi.fn();
  const onTap = vi.fn();
  render(<Bar onUp={onUp} onTap={onTap} />);
  const bar = screen.getByTestId('bar');
  const press = (to) => {
    fireEvent.pointerDown(bar, { clientY: 100 });
    if (to !== 100) fireEvent.pointerMove(bar, { clientY: to });
    fireEvent.pointerUp(bar, { clientY: to });
    fireEvent.click(bar);
  };
  press(40);
  expect([onUp.mock.calls.length, onTap.mock.calls.length]).toEqual([1, 0]);
  press(100);
  expect([onUp.mock.calls.length, onTap.mock.calls.length]).toEqual([1, 1]);
});
