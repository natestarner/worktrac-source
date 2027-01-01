import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import WorkoutCard from './WorkoutCard';

const PROGRAM = { programId: 1, name: 'Strong Base', done: 6, total: 12, finished: false };
const CARD = { personName: 'Sam', date: 'Thu, Dec 31', tiles: [{ label: 'sets', value: 3 }] };
const FIRST = { text: 'Your first workout this week.', emphasis: null };

// 2.7's end user test, LOOK-F7: without signal Safari showed a broken picture for half a second.
it('holds its logo itself, with nothing to load', () => {
  render(<WorkoutCard {...CARD} />);
  expect(screen.getByAltText('Huddle').src).toMatch(/^data:image\/svg/);
});

it('says when a week of the program is done, and what is next', () => {
  render(<WorkoutCard {...CARD} program={{ ...PROGRAM, week: 2, next: 'Push Day' }} />);

  expect(screen.getByText('Week 2 done').closest('p')).toHaveTextContent('Week 2 done · Push Day is next');
});

it('doesn’t count the calendar’s week over the program’s, and keeps real news', () => {
  const { rerender } = render(<WorkoutCard {...CARD} headline={FIRST} program={PROGRAM} />);
  expect(screen.getByText(FIRST.text)).toBeInTheDocument();

  rerender(<WorkoutCard {...CARD} headline={FIRST} program={{ ...PROGRAM, week: 2 }} />);
  expect(screen.queryByText(FIRST.text)).not.toBeInTheDocument();

  rerender(<WorkoutCard {...CARD} headline={{ text: 'A new best on Bench.', emphasis: 'Bench' }} program={{ ...PROGRAM, week: 2 }} />);
  expect(screen.getByText('Bench')).toBeInTheDocument();
});
