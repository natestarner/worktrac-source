import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ProgramNote from './ProgramNote';

// As Huddle's own programs write theirs (Nate, 2026-12-29): who it is for and safety always show, tips wait behind More.
const LONG = `Build strength at home with a pair of dumbbells. Three days a week, with a day between.
If something hurts, stop and swap it. Under 18? Lift with an adult who knows the moves.

Warm up: One light set first.
Too heavy for 8 reps: Do fewer and build up.
You can do this.
After this: Four Days at the Gym.`;

describe('ProgramNote', () => {
  it('keeps the safety line on screen and the tips behind More', () => {
    render(<ProgramNote note={LONG} />);
    expect(screen.getByText(/^If something hurts, stop and swap it/)).toBeInTheDocument();
    expect(screen.queryByText(/One light set first/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More: about this program' }));
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Warm up: One light set first.',
      'Too heavy for 8 reps: Do fewer and build up.',
      'You can do this.',
      'After this: Four Days at the Gym.',
    ]);
    expect(screen.getByText('Too heavy for 8 reps:').tagName).toBe('STRONG');

    fireEvent.click(screen.getByRole('button', { name: 'Less: about this program' }));
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it.each([
    ['a short one, whatever its lines', 'Easy does it.\n\nRest when you need to.'],
    ['a long one with no empty line', 'Rest when you need to. '.repeat(20).trim()],
  ])('hides nothing of %s', (_, note) => {
    const { container } = render(<ProgramNote note={note} />);
    expect(container.textContent).toBe(note);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
