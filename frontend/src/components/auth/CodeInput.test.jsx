import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CodeInput from './CodeInput';

function Field({ start = '', ...rest }) {
  const [code, setCode] = useState(start);
  return <CodeInput aria-label="Code" value={code} onChange={setCode} {...rest} />;
}

const paste = (text) => fireEvent.paste(screen.getByLabelText('Code'), { clipboardData: { getData: () => text } });

describe('CodeInput', () => {
  // What iOS, Android and password managers go by to offer the emailed code, and no maxLength, which
  // would cut a paste before the digits are pulled out.
  it('is a one-time-code box with no length limit', () => {
    render(<Field />);
    const field = screen.getByLabelText('Code');
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    expect(field).toHaveAttribute('inputmode', 'numeric');
    expect(field).not.toHaveAttribute('maxlength');
  });

  it('keeps only digits as they are typed', () => {
    render(<Field />);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '12a3' } });
    expect(screen.getByLabelText('Code')).toHaveValue('123');
  });

  it('takes a pasted code with words around it, over the one that was there', () => {
    render(<Field start="111111" />);
    paste('Your code is 482 913. It expires in 15 minutes.');
    expect(screen.getByLabelText('Code')).toHaveValue('482913');
  });

  it('draws each digit in a box of its own, read by nobody twice', () => {
    const { container } = render(<Field start="482" />);
    const boxes = [...container.querySelectorAll('.code-cell')];
    expect(boxes.map((b) => b.textContent)).toEqual(['4', '8', '2', '', '', '']);
    expect(boxes.map((b) => b.classList.contains('code-cell--next')).indexOf(true)).toBe(3);
    expect(container.querySelector('.code-cells')).toHaveAttribute('aria-hidden', 'true');
  });

  it('writes on from the last digit wherever it is tapped', () => {
    render(<Field start="482" />);
    const field = screen.getByLabelText('Code');
    field.setSelectionRange(1, 1);
    fireEvent.select(field);
    expect(field.selectionStart).toBe(3);
  });

  it('starts over with the next digit after a refused code, and only then', () => {
    const { rerender } = render(<Field start="111111" />);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '1111112' } });
    expect(screen.getByLabelText('Code')).toHaveValue('111111');
    rerender(<Field start="111111" invalid />);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '1111112' } });
    expect(screen.getByLabelText('Code')).toHaveValue('2');
  });

  it('leaves a paste with no code in it to the browser', () => {
    render(<Field start="12" />);
    expect(paste('hello')).toBe(true); // not prevented
    expect(screen.getByLabelText('Code')).toHaveValue('12');
  });
});
