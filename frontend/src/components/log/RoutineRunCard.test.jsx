import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RoutineRunCard from './RoutineRunCard';

const names = ['Bench Press', 'Overhead Press', 'Dips'];
const catalog = [{ id: 1, name: 'Barbell Bench Press', imageKey: 'barbell-bench-press' }];

function card(props = {}, exerciseNames = names) {
  const exercises = exerciseNames.map((exerciseName, i) => ({ exerciseId: i + 1, exerciseName }));
  return (
    <RoutineRunCard
      routine={{ id: 9, name: 'Push Day', exercises }}
      index={0}
      progress={{ done: exercises.map(() => false), skipped: exercises.map(() => false), nextIndex: 1 }}
      catalog={catalog}
      barHasNext
      onJump={vi.fn()}
      onNext={vi.fn()}
      onEnd={vi.fn()}
      {...props}
    />
  );
}

const finishing = (done, skipped = done.map(() => false)) => ({ index: done.length - 1, progress: { done, skipped, nextIndex: null } });
const next = () => screen.getByRole('button', { name: 'Next exercise' });
const finish = () => screen.getByRole('button', { name: 'Finish routine' });
const checks = () => [...document.querySelectorAll('.routine-run-check')];

describe('RoutineRunCard', () => {
  it('names each picture by the routine\'s name for it and its status, and jumps to it', () => {
    const onJump = vi.fn();
    render(card({ index: 2, onJump, progress: { done: [true, false, false], skipped: [false, true, false], nextIndex: null } }));

    const row = within(screen.getByTestId('routine-pills'));
    expect(row.getByRole('button', { name: 'Bench Press, done' })).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Overhead Press, skipped' })).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Dips' })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('3 of 3')).toBeInTheDocument();

    fireEvent.click(row.getByRole('button', { name: 'Bench Press, done' }));
    expect(onJump).toHaveBeenCalledWith(0);
  });

  it('draws the same exercise twice as two steps', () => {
    render(card({}, ['Bench Press', 'Dips', 'Bench Press']));
    expect(screen.getAllByRole('button', { name: 'Bench Press' })).toHaveLength(2);
  });

  // Its name stays "Next exercise", so the exercise's own name is only ever its picture's.
  it('says what is next as the panel\'s description', () => {
    render(card());
    expect(next()).toHaveAccessibleDescription('Overhead Press');
    expect(next()).toHaveTextContent('Up next');
  });

  it('gives a long name the whole panel', () => {
    render(card({}, ['Bench Press', 'Single Arm Half Kneeling Cable Overhead Press']));
    expect(next()).toHaveClass('routine-next--long');
  });

  it.each([
    ['the last one still to do', [true, true, false], undefined, 'Last one'],
    ['one passed over', [true, false, true], [false, true, false], '1 skipped'],
    ['everything done', [true, true, true], undefined, 'All 3 done'],
  ])('finishing with %s', (_, done, skipped, eyebrow) => {
    render(card(finishing(done, skipped)));
    expect(finish()).toHaveTextContent(eyebrow);
    if (done.every(Boolean)) expect(finish()).toHaveClass('routine-next--done');
    else expect(finish()).toHaveTextContent(`${done.filter(Boolean).length}/3`);
  });

  it('draws one smooth ring once there are too many exercises for pieces', () => {
    render(card(finishing(Array.from({ length: 20 }, (_, i) => i < 5)), Array.from({ length: 20 }, (_, i) => `Lift ${i}`)));
    expect(document.querySelectorAll('.routine-ring-arc')).toHaveLength(2);
  });

  // Next turns into the exercise after it, so the second half of a double tap would skip one.
  it('takes a double click on Next as one', () => {
    const onNext = vi.fn();
    render(card({ onNext }));
    fireEvent.click(next(), { detail: 1 });
    fireEvent.click(next(), { detail: 2 });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('animates a check only for a set logged while it is on screen', () => {
    const { rerender } = render(card({ progress: { done: [true, false, false], skipped: [false, false, false], nextIndex: 1 } }));
    expect(checks()[0]).not.toHaveClass('routine-run-check--new');

    rerender(card({ index: 1, progress: { done: [true, true, false], skipped: [false, false, false], nextIndex: 2 } }));
    expect(checks()[0]).not.toHaveClass('routine-run-check--new');
    expect(checks()[1]).toHaveClass('routine-run-check--new');
  });
});
