import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CANT_REACH } from '../../api/client';
import FormError from './FormError';

describe('FormError', () => {
  it('not reaching Huddle is a quiet note, not a red banner', () => {
    render(<FormError>{CANT_REACH}</FormError>);
    const note = screen.getByRole('alert');
    expect(note).toHaveTextContent(CANT_REACH.replace('.', ''));
    expect(note).toHaveClass('form-note');
  });

  it('anything else is the banner, with its code', () => {
    render(<FormError code="1001">Wrong email or password</FormError>);
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong email or passwordError code: 1001');
    expect(screen.getByRole('alert')).not.toHaveClass('form-note');
  });

  it('nothing wrong, nothing shown', () => {
    const { container } = render(<FormError>{''}</FormError>);
    expect(container).toBeEmptyDOMElement();
  });
});
