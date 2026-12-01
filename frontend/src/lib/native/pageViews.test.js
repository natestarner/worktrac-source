import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => env.native,
    getPlatform: () => (env.native ? 'ios' : 'web'),
  },
}));

import { sendPageView } from './pageViews';

describe('sendPageView', () => {
  let sendBeacon;

  beforeEach(() => {
    env.native = false;
    sendBeacon = vi.fn(() => true);
    Object.defineProperty(navigator, 'sendBeacon', { value: sendBeacon, configurable: true, writable: true });
  });

  afterEach(() => {
    delete navigator.sendBeacon;
  });

  it('on the web, sends the page and nothing else as a text beacon', () => {
    expect(sendPageView('/app/history')).toBe(true);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [url, body] = sendBeacon.mock.calls[0];
    expect(url).toMatch(/\/public\/page-views$/);
    // A string body is sent as text/plain, which needs no CORS preflight.
    expect(typeof body).toBe('string');
    expect(JSON.parse(body)).toEqual({ source: 'APP', page: '/app/history' });
  });

  // The App Store privacy label says the app collects no usage data; keeping that true was part of
  // choosing anonymous counts.
  it('in the App Store app, sends nothing', () => {
    env.native = true;
    expect(sendPageView('/app/history')).toBe(false);
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it('sends nothing for a page that is not counted', () => {
    expect(sendPageView(null)).toBe(false);
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it('never throws, even when the browser refuses the beacon', () => {
    sendBeacon.mockImplementation(() => {
      throw new TypeError('blocked');
    });
    expect(() => sendPageView('/login')).not.toThrow();
  });
});
