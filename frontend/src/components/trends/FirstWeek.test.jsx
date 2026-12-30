import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FirstWeek from './FirstWeek';

// Nate, 2026-12-30: "C. Pick your first one": this week, with today waiting.
describe('FirstWeek', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-31T03:30:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('shows this week from Monday, with today ringed in the zone it is read in', () => {
    render(<MemoryRouter><FirstWeek name={null} zone="America/New_York" /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Your first week' })).toBeInTheDocument();
    const days = screen.getAllByRole('listitem');
    expect(days.map((d) => d.querySelector('b').textContent)).toEqual(['28', '29', '30', '31', '1', '2', '3']);
    expect(days.map((d) => d.dataset.when)).toEqual(['past', 'past', 'today', 'ahead', 'ahead', 'ahead', 'ahead']);
    expect(days[2]).toHaveTextContent('Today');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Log a workout']);
  });
});
