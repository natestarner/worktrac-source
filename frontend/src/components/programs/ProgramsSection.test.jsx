import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ProgramsSection from './ProgramsSection';

const open = vi.fn();
vi.mock('./programRoutes', () => ({ useOpenProgram: () => open }));

// Nate, 2026-12-30: a program's card has a button, named for where it goes. Start stays on its page and on Log.
it('has a button on each card that opens the program', () => {
  const program = (id, name, mine) => ({ id, name, timesAround: 1, people: [], workouts: [{ id: id * 10, week: 1, routineId: 1, name: 'Legs' }], mine });
  const doing = program(3, 'Strong at Home', { trainingDays: null, entries: [], startedAt: '2026-12-20T10:00:00Z', endedAt: null });
  render(<ProgramsSection programs={[program(4, 'Dumbbells', null), doing]} active={doing} />);
  const buttons = screen.getAllByRole('button', { name: /^See program/ });
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['See program: Strong at Home', 'See program: Dumbbells']);
  fireEvent.click(buttons[1]);
  expect(open).toHaveBeenCalledWith(4);
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
});
