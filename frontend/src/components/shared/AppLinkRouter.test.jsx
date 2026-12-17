import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppLinkRouter from './AppLinkRouter';
import { listenForAppLinks, listenForPushTaps } from '../../lib/native';

vi.mock('../../lib/native', () => ({ listenForAppLinks: vi.fn(), listenForPushTaps: vi.fn() }));

let goTo;
function Harness() {
  const navigate = useNavigate();
  goTo = navigate;
  return <div data-testid="path">{useLocation().pathname + useLocation().search}</div>;
}

beforeEach(() => {
  listenForAppLinks.mockReset();
  listenForAppLinks.mockReturnValue(() => {});
  listenForPushTaps.mockReset();
  listenForPushTaps.mockReturnValue(() => {});
});

describe('AppLinkRouter', () => {
  // navigate is a new function on every pathname change, and subscribing per identity re-read the
  // launch link on every tab tap -- straight back to the billing screen after an App Store checkout.
  it('subscribes once, however often the route changes', () => {
    render(
      <MemoryRouter initialEntries={['/app/billing']}>
        <AppLinkRouter />
        <Harness />
      </MemoryRouter>,
    );
    act(() => goTo('/app/log'));
    act(() => goTo('/app/history'));

    expect(listenForAppLinks).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('path').textContent).toBe('/app/history');
  });

  it('routes a link with the current navigate after the route has moved on', () => {
    render(
      <MemoryRouter initialEntries={['/app/log']}>
        <AppLinkRouter />
        <Harness />
      </MemoryRouter>,
    );
    act(() => goTo('/app/history'));
    const onPath = listenForAppLinks.mock.calls[0][0];
    act(() => onPath('/join?i=5'));

    expect(screen.getByTestId('path').textContent).toBe('/join?i=5');
  });

  // Phase 6: a tapped invitation opens its follow page, subscribed once like the links.
  it('opens the follow page from a tapped push, subscribed once', () => {
    render(
      <MemoryRouter initialEntries={['/app/log']}>
        <AppLinkRouter />
        <Harness />
      </MemoryRouter>,
    );
    act(() => goTo('/app/history'));
    expect(listenForPushTaps).toHaveBeenCalledTimes(1);
    act(() => listenForPushTaps.mock.calls[0][0]('/app/follow/g1?person=8'));
    expect(screen.getByTestId('path').textContent).toBe('/app/follow/g1?person=8');
  });
});
