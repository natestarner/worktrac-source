import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SearchInput from './SearchInput';

function Field({ onClear = () => {} }) {
  const [value, setValue] = useState('');
  return (
    <SearchInput
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClear={() => {
        onClear();
        setValue('');
      }}
      aria-label="Search all exercises"
    />
  );
}

describe('SearchInput', () => {
  it('offers the clear X only while there is something to clear', () => {
    render(<Field />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search all exercises'), { target: { value: 'squat' } });
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
  });

  it('clears the field', () => {
    const onClear = vi.fn();
    render(<Field onClear={onClear} />);
    const field = screen.getByLabelText('Search all exercises');
    fireEvent.change(field, { target: { value: 'squat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(field).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  // A tap on the X must not take focus from the field: with the keyboard up, the next search is
  // typed straight away. Its mousedown's default (moving focus) is what is cancelled.
  it('does not take focus from the field when pressed', () => {
    render(<Field />);
    const field = screen.getByLabelText('Search all exercises');
    fireEvent.change(field, { target: { value: 'squat' } });
    field.focus();
    const x = screen.getByRole('button', { name: 'Clear search' });
    expect(fireEvent.mouseDown(x)).toBe(false); // default prevented
    fireEvent.click(x);
    expect(field).toHaveFocus();
  });

  // Reached by Tab, the X holds focus and then disappears: focus goes back to the field, never to
  // the page.
  it('returns focus to the field when the X itself had it', () => {
    render(<Field />);
    const field = screen.getByLabelText('Search all exercises');
    fireEvent.change(field, { target: { value: 'squat' } });
    const x = screen.getByRole('button', { name: 'Clear search' });
    x.focus();
    fireEvent.click(x);
    expect(field).toHaveFocus();
  });

  it('passes a ref through to the input', () => {
    const ref = { current: null };
    render(<SearchInput ref={ref} value="" onChange={() => {}} onClear={() => {}} aria-label="Find" />);
    expect(ref.current).toBe(screen.getByLabelText('Find'));
  });
});
