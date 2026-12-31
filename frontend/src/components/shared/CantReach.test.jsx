import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import CantReach from './CantReach';

describe('CantReach', () => {
  it('says what happened and offers what it was given', () => {
    render(
      <CantReach title="Couldn’t reach Huddle" body="Check it.">
        <button>Try again</button>
      </CantReach>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t reach HuddleCheck it.Try again');
    expect(screen.getByRole('heading', { name: 'Couldn’t reach Huddle' })).toBeInTheDocument();
  });

  // Nate saw two moving versions and wanted neither (2026-12-31).
  it('stands still', () => {
    const { container } = render(<CantReach title="A" body="B" />);
    expect(container.querySelector('svg').getAttribute('class')).toBeNull();
    expect(container.querySelector('animate, animateTransform')).toBeNull();
    const rules = readFileSync('src/index.css', 'utf8').match(/\.cant-reach[^{]*\{[^}]*\}/g);
    expect(rules.length).toBeGreaterThan(3);
    expect(rules.join('')).not.toMatch(/animation|transition/);
  });
});
