import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  // The block behind a phone's chosen tab: moved by CSS from this number, hidden where no tab is lit.
  it.each([
    ['/app/log/exercise/42', '0', false],
    ['/app/prs', '2', false],
    ['/app/routines/7', '3', false],
    ['/app/settings', '0', true],
  ])('puts the marker behind the lit tab on %s', (pathname, place, hidden) => {
    renderAt(pathname);
    const marker = document.querySelector('.tab-marker');
    expect(marker.style.getPropertyValue('--active-tab')).toBe(place);
    expect(marker.classList.contains('tab-marker--none')).toBe(hidden);
  });

  // Back keeping its place is the browser's own scroll memory: keyboard-scroll.spec.ts.
  describe('opening a tab at its top', () => {
    afterEach(() => vi.restoreAllMocks());

    it('scrolls to the top on a tap', () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      renderAt('/app/log');
      expect(scrollTo).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('link', { name: 'History' }));
      expect(scrollTo).toHaveBeenCalledWith(0, 0);
    });

    it('leaves the page where it is when the tab opens in a new window', () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      renderAt('/app/log');
      fireEvent.click(screen.getByRole('link', { name: 'History' }), { ctrlKey: true });
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  it('links to the Log page when nothing is passed (the boot skeleton)', () => {
    expect(renderAt('/app/log')).toHaveAttribute('href', '/app/log');
  });
});

// A routine's page opened from the Log page's "Start a routine" list is still the Log tab's (Duet,
// loop 1): Log stays lit, Routines doesn't. Opened from the Routines tab, Routines is lit.
describe('TabsNav on a routine page', () => {
  function renderRoutinePage(state) {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/app/routines/12', state }]}>
        <TabsNav />
      </MemoryRouter>,
    );
    return { log: screen.getByRole('link', { name: 'Log' }), routines: screen.getByRole('link', { name: 'Routines' }) };
  }

  it('lights Log when it was opened from the Log page', () => {
    const { log, routines } = renderRoutinePage({ from: 'log' });
    expect(log).toHaveClass('is-active');
    expect(log).toHaveAttribute('aria-current', 'page');
    expect(routines).not.toHaveClass('is-active');
    expect(routines).not.toHaveAttribute('aria-current', 'page');
  });

  it('lights Routines when it was opened from the Routines tab', () => {
    const { log, routines } = renderRoutinePage({ from: 'routines' });
    expect(routines).toHaveClass('is-active');
    expect(routines).toHaveAttribute('aria-current', 'page');
    expect(log).not.toHaveClass('is-active');
  });
});

// AppShell closes a past workout being edited on this.
describe('TabsNav onLeaveLog', () => {
  it('is called for another tab, not for Log or a tab opened in a new window', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const onLeaveLog = vi.fn();
    render(
      <MemoryRouter initialEntries={['/app/log']}>
        <TabsNav onLeaveLog={onLeaveLog} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Log' }));
    fireEvent.click(screen.getByRole('link', { name: 'History' }), { ctrlKey: true });
    expect(onLeaveLog).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'History' }));
    expect(onLeaveLog).toHaveBeenCalledTimes(1);
  });
});
