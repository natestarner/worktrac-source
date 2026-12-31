import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Facts from './Facts';

describe('Facts', () => {
  it('reads as one line with a dot between the facts, from a string or a list', () => {
    const { container, rerender } = render(<Facts parts="About 8 min · Timed · 4 rounds" />);
    expect(container.textContent).toBe('About 8 min · Timed · 4 rounds');
    rerender(<Facts parts={[<b key="lead">3 exercises</b>, null, 'Self-paced']} />);
    expect(container.textContent).toBe('3 exercises · Self-paced');
  });

  it('keeps each dot with the fact after it, never at the end of one', () => {
    const { container } = render(<Facts parts="Timed · 4 rounds" />);
    expect([...container.querySelectorAll('.fact')].map((f) => f.textContent)).toEqual(['Timed', ' · 4 rounds']);
  });
});
