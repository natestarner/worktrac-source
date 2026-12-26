import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExerciseSelect from './ExerciseSelect';

const named = (...names) => names.map((name, i) => ({ id: i + 1, name }));
const nine = named('Back Squat', 'Bench Press', 'Chin-up', 'Deadlift', 'Dip', 'Lunge', 'Overhead Press', 'Plank', 'Row');

function open(props) {
  const onChange = vi.fn();
  render(<ExerciseSelect exercises={nine} value={2} onChange={onChange} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Choose an exercise' }));
  return { onChange, sheet: within(screen.getByRole('dialog', { name: 'Choose an exercise' })) };
}
const rows = (sheet) => sheet.getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((n) => n !== 'Close' && n !== 'Clear search');

describe('ExerciseSelect', () => {
  it('lists them as given, and marks the one on screen', () => {
    const { sheet } = open();
    expect(rows(sheet)).toEqual(nine.map((e) => e.name));
    expect(sheet.getByRole('button', { name: 'Bench Press' })).toHaveAttribute('aria-current', 'true');
    expect(sheet.getByRole('button', { name: 'Dip' })).not.toHaveAttribute('aria-current');
  });

  it('searches, says when nothing matches, and starts whole again next time', () => {
    const { sheet, onChange } = open();
    fireEvent.change(sheet.getByRole('searchbox', { name: 'Search your exercises' }), { target: { value: 'press' } });
    expect(rows(sheet)).toEqual(['Bench Press', 'Overhead Press']);
    fireEvent.change(sheet.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(sheet.getByText('None of your exercises match.')).toBeInTheDocument();
    fireEvent.change(sheet.getByRole('searchbox'), { target: { value: 'dead' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Deadlift' }));
    expect(onChange).toHaveBeenCalledWith(4);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose an exercise' }));
    expect(rows(within(screen.getByRole('dialog')))).toHaveLength(9);
  });

  it('has no search field over a short list', () => {
    const { sheet } = open({ exercises: named('Bench Press', 'Row'), value: 1 });
    expect(sheet.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  // The Log screen's search hides the library's behind the household's own; both were logged here.
  it('finds both of two exercises with one name', () => {
    const { sheet } = open({ exercises: [...nine, { id: 10, name: 'Dip', isGlobal: true }].map((e) => ({ isGlobal: false, ...e })) });
    fireEvent.change(sheet.getByRole('searchbox'), { target: { value: 'dip' } });
    expect(rows(sheet)).toEqual(['Dip', 'Dip']);
  });
});
