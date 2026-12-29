import { beforeEach, describe, expect, it, vi } from 'vitest';
import appInfo from '../../../ios/App/App/Info.plist?raw';
import widgetInfo from '../../../ios/App/HuddleWidgets/Info.plist?raw';
import project from '../../../ios/App/App.xcodeproj/project.pbxproj?raw';
import fastfile from '../../../fastlane/Fastfile?raw';

const env = vi.hoisted(() => ({ native: false, platform: 'web', calls: {}, registered: 0 }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => env.platform },
  // A Proxy that answers every name, `then` included, as a real Capacitor plugin does.
  registerPlugin: () => {
    env.registered += 1;
    return new Proxy({}, { get: (_, name) => (...args) => env.calls[name]?.(...args) ?? new Promise(() => {}) });
  },
}));

import { endLiveActivity, setLiveActivityCards, showLiveActivity } from './liveActivity';

beforeEach(() => {
  env.native = true;
  env.platform = 'ios';
  env.calls = { show: vi.fn(async () => {}), end: vi.fn(async () => {}) };
});

it('does nothing at all on the web', async () => {
  env.native = false;
  env.platform = 'web';
  await showLiveActivity({ key: 'k' });
  await endLiveActivity();
  expect(env.registered).toBe(0);
});

it('hands iOS the card as text, with when it goes stale', async () => {
  const content = { key: 'run-k', title: 'Plank', staleAt: 5 };
  const later = { key: 'run-k', title: 'Rest' };
  await showLiveActivity(content, [{ at: 3, content: later }]);
  expect(env.calls.show).toHaveBeenCalledWith({
    key: 'run-k',
    staleAt: 5,
    content: JSON.stringify(content),
    ahead: [{ at: 3, key: 'run-k', staleAt: 0, content: JSON.stringify(later) }],
  });
  await endLiveActivity();
  expect(env.calls.end).toHaveBeenCalled();
});

it('hands iOS the cards for a tap on the Watch as text, once while they stay the same', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  env.calls.cards = vi.fn(async () => {});
  await setLiveActivityCards(() => null); // the first word, even "none": the app may hold a reloaded page's
  await setLiveActivityCards(() => ({ runKey: 'k' }));
  await setLiveActivityCards(() => ({ runKey: 'k' }));
  await setLiveActivityCards(() => null);
  expect(env.calls.cards.mock.calls).toEqual([[{ cards: '' }], [{ cards: '{"runKey":"k"}' }], [{ cards: '' }]]);
  // An app from before these cards, or cards that can't be built: a warning, and the card waits for the page.
  env.calls.cards = vi.fn(async () => Promise.reject(new Error('not implemented')));
  await expect(setLiveActivityCards(() => ({ runKey: 'j' }))).resolves.toBeUndefined();
  await expect(setLiveActivityCards(() => { throw new Error('unreadable run'); })).resolves.toBeUndefined();
});

it('builds no cards at all on the web', async () => {
  env.native = false;
  env.platform = 'web';
  const build = vi.fn();
  await setLiveActivityCards(build);
  expect(build).not.toHaveBeenCalled();
});

it('never throws when iOS refuses', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  env.calls = { show: vi.fn(async () => Promise.reject(new Error('no'))), end: vi.fn(async () => Promise.reject(new Error('no'))) };
  await expect(showLiveActivity({ key: 'k' })).resolves.toBeUndefined();
  await expect(endLiveActivity()).resolves.toBeUndefined();
});

// Each of these fails only on a phone or in App Store Connect, long after the code looked right.
describe('the iOS project', () => {
  it('declares Live Activities, and an extension with the app’s version', () => {
    expect(appInfo).toMatch(/<key>NSSupportsLiveActivities<\/key>\s*<true\/>/);
    expect(widgetInfo).toContain('<string>$(MARKETING_VERSION)</string>');
    expect(widgetInfo).toContain('<string>$(CURRENT_PROJECT_VERSION)</string>');
    expect(widgetInfo).toContain('<string>$(APP_LINK_DOMAIN)</string>');
  });

  it('gives each target its own id from one setting', () => {
    expect(project.match(/PRODUCT_BUNDLE_IDENTIFIER = "\$\(APP_BUNDLE_ID\)";/g)).toHaveLength(2);
    expect(project.match(/PRODUCT_BUNDLE_IDENTIFIER = "\$\(APP_BUNDLE_ID\)\.widgets";/g)).toHaveLength(2);
    expect(fastfile).not.toContain('"PRODUCT_BUNDLE_IDENTIFIER=');
  });
});
