import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RoutineRunCard from './RoutineRunCard';

const names = ['Bench Press', 'Overhead Press', 'Dips'];
const catalog = [{ id: 1, name: 'Barbell Bench Press', imageKey: 'barbell-bench-press' }];

// utils/routineProgress.js's answer, one set each unless `sets` says otherwise.
const progress = (p) => ({ sets: p.done.map((isDone) => ({ logged: isDone ? 1 : 0, of: null })), ...p });

function card(props = {}, exerciseNames = names) {
  const exercises = exerciseNames.map((exerciseName, i) => ({ exerciseId: i + 1, exerciseName }));
  return (
    <RoutineRunCard
      routine={{ id: 9, name: 'Push Day', exercises }}
      index={0}
      progress={progress({ done: exercises.map(() => false), skipped: exercises.map(() => false), nextIndex: 1 })}
      catalog={catalog}
      barHasNext={false}
      onJump={vi.fn()}
      onNext={vi.fn()}
      onEnd={vi.fn()}
      {...props}
    />
  );
}

const ending = (done, skipped = done.map(() => false)) => ({ index: done.length - 1, progress: progress({ done, skipped, nextIndex: null }) });
const next = () => screen.getByRole('button', { name: 'Next exercise' });
const end = () => screen.getByRole('button', { name: /^(End|Finish) routine$/ });
const checks = () => [...document.querySelectorAll('.routine-run-check')];

describe('RoutineRunCard', () => {
  it('counts a target’s sets in the check’s corner until they are all in, and says so in words', () => {
    const sets = [{ logged: 3, of: 3 }, { logged: 1, of: 3 }, { logged: 0, of: 1 }];
    render(card({ index: 1, progress: progress({ done: [true, false, false], skipped: [false, false, false], nextIndex: 2, sets }) }));
    expect([...document.querySelectorAll('.routine-run-sets')].map((el) => el.textContent)).toEqual(['1/3', '×1']);
    expect(checks()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Bench Press, done' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Overhead Press, 1 of 3 sets' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dips, 1 set' })).toBeInTheDocument();
  });

  it('names each picture by the routine\'s name for it and its status, and jumps to it', () => {
    const onJump = vi.fn();
    render(card({ index: 2, onJump, progress: progress({ done: [true, false, false], skipped: [false, true, false], nextIndex: null }) }));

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

  // Nate, 2026-12-26: no "Up next" in the card at any width, since the bar says it and has Next.
  it('leaves Next to the bar', () => {
    render(card({ barHasNext: true }));
    expect(screen.queryByRole('button', { name: 'Next exercise' })).not.toBeInTheDocument();
  });

  // Its name stays "Next exercise", so the exercise's own name is only ever its picture's.
  it('has its own Next while something else has the bar', () => {
    render(card());
    expect(next()).toHaveAccessibleDescription('Overhead Press');
  });

  // Nate, 2026-12-25: a finish block at the card's end looked out of place.
  it.each([
    ['the last one still to do', [true, true, false], undefined],
    ['one passed over', [true, false, true], [false, true, false]],
  ])('with %s and nothing ahead, only End routine is left', (_, done, skipped) => {
    render(card(ending(done, skipped)));
    expect(screen.queryByRole('button', { name: 'Next exercise' })).not.toBeInTheDocument();
    expect(end()).toHaveTextContent('End routine');
    expect(end()).not.toHaveClass('routine-run-end--finish');
  });

  it('End routine becomes Finish routine once every exercise is done, wherever the routine is', () => {
    const onEnd = vi.fn();
    render(card({ onEnd, ...ending([true, true, true]), index: 0 }));
    expect(end()).toHaveTextContent('Finish routine');
    expect(end()).toHaveClass('routine-run-end--finish');
    fireEvent.click(end());
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  // Next turns into the exercise after it, so the second half of a double tap would skip one.
  it('takes a double click on Next as one', () => {
    const onNext = vi.fn();
    render(card({ onNext }));
    fireEvent.click(next(), { detail: 1 });
    fireEvent.click(next(), { detail: 2 });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  // The row goes after the last step, and something else can be where it was.
  it('does not take the second half of a double click on Next as a tap on a picture', () => {
    const onJump = vi.fn();
    render(card({ onJump }));
    fireEvent.click(next(), { detail: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Dips' }), { detail: 2 });
    expect(onJump).not.toHaveBeenCalled();
  });

  it('animates a check only for a set logged while it is on screen', () => {
    const { rerender } = render(card({ progress: progress({ done: [true, false, false], skipped: [false, false, false], nextIndex: 1 }) }));
    expect(checks()[0]).not.toHaveClass('routine-run-check--new');

    rerender(card({ index: 1, progress: progress({ done: [true, true, false], skipped: [false, false, false], nextIndex: 2 }) }));
    expect(checks()[0]).not.toHaveClass('routine-run-check--new');
    expect(checks()[1]).toHaveClass('routine-run-check--new');
  });
});
