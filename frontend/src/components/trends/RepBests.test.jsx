import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import RepBests from './RepBests';

// "Dec 28" in January read as next December's (NUM-F10).
it('gives a day from another year its year, like the records above it', () => {
  const year = new Date().getFullYear();
  const best = (reps, y) => ({ reps, weightLb: 100, startedAt: `${y}-01-01T12:00:00Z` });
  render(<RepBests unit="lb" bests={[best(1, year - 1), best(5, year)]} onOpenDates={() => {}} />);
  expect(screen.getByText(`Jan 1, ${year - 1}`)).toBeInTheDocument();
  expect(screen.getByText('Jan 1')).toBeInTheDocument();
});
