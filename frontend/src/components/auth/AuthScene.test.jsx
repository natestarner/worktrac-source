import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AuthScene from './AuthScene';

describe('AuthScene', () => {
  it('says nothing to a screen reader', () => {
    const { container } = render(<AuthScene />);
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('asks for the picture only where it shows', () => {
    const { container } = render(<AuthScene />);
    expect(container.querySelector('img')).toHaveAttribute('loading', 'lazy');
  });

  it('takes the phone away when the picture fails, and keeps the line', () => {
    const { container } = render(<AuthScene />);
    fireEvent.error(container.querySelector('img'));
    expect(container.querySelector('.auth-phone')).toBeNull();
    expect(container).toHaveTextContent('One screen, everyone’s workout.');
  });
});
