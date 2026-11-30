import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import TabsNav from './TabsNav';

function renderAt(pathname, logPath) {
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <TabsNav logPath={logPath} />
    </MemoryRouter>,
  );
  return screen.getByRole('link', { name: 'Log' });
}

// The Log tab goes back to the last Log screen (an open exercise is a route of its own), and is lit
// on every Log screen however its link reads.
describe('TabsNav Log tab', () => {
  it('links to the last Log screen, so checking History mid-set comes back to the exercise', () => {
    const log = renderAt('/app/history', '/app/log/exercise/42');
    expect(log).toHaveAttribute('href', '/app/log/exercise/42');
    expect(log).not.toHaveClass('is-active');
    expect(log).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  });

  it.each(['/app/log', '/app/log/search', '/app/log/exercise/42'])('is lit on %s', (pathname) => {
    const log = renderAt(pathname, '/app/log/exercise/42');
    expect(log).toHaveClass('is-active');
    expect(log).toHaveAttribute('aria-current', 'page');
  });

  // The moment after leaving an exercise for the Log page, its link still names the exercise.
  it('stays lit on the Log page while its link still names the exercise just left', () => {
    const log = renderAt('/app/log', '/app/log/exercise/42');
    expect(log).toHaveClass('is-active');
  });

  it('links to the Log page when nothing is passed (the boot skeleton)', () => {
    expect(renderAt('/app/log')).toHaveAttribute('href', '/app/log');
  });
});
