import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LastWorkoutNote from './LastWorkoutNote';

// jsdom lays nothing out, so how tall the note is against its two lines is stated here.
function noteHeights(scrollHeight, clientHeight) {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(clientHeight);
}

describe('LastWorkoutNote', () => {
  afterEach(() => vi.restoreAllMocks());

  it('has nothing to tap when the note fits', () => {
    noteHeights(34, 34);
    render(<LastWorkoutNote note="Felt easy" />);
    expect(screen.getByText('Felt easy')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens a long note in place and closes it again', () => {
    noteHeights(200, 34);
    render(<LastWorkoutNote note="Left knee felt tight from the second set on" />);
    const more = screen.getByRole('button', { name: 'More: note from last time' });
    expect(more).toHaveAttribute('aria-expanded', 'false');

    more.focus();
    fireEvent.click(more);
    const less = screen.getByRole('button', { name: 'Less: note from last time' });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    expect(less).toHaveFocus();

    fireEvent.click(less);
    expect(screen.getByRole('button', { name: 'More: note from last time' })).toBeInTheDocument();
  });

  it('keeps its space, but not its text or its button, while the card shows another page', () => {
    noteHeights(200, 34);
    render(<LastWorkoutNote note="Left knee felt tight" hidden />);
    expect(screen.getByText('Left knee felt tight')).not.toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
