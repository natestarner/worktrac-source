import { beforeEach, expect, it, vi } from 'vitest';
import appInfo from '../../../ios/App/App/Info.plist?raw';
import entitlements from '../../../ios/App/App/App.entitlements?raw';

const env = vi.hoisted(() => ({ native: false, platform: 'web', calls: {}, registered: 0 }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => env.platform },
  // A Proxy that answers every name, `then` included, as a real Capacitor plugin does.
  registerPlugin: () => {
    env.registered += 1;
    return new Proxy({}, { get: (_, name) => (...args) => env.calls[name]?.(...args) ?? new Promise(() => {}) });
  },
}));

import { askForWorkoutAccess, endWorkoutSession, keepWorkoutSession } from './workoutSession';

beforeEach(() => {
  env.native = true;
  env.platform = 'ios';
  env.calls = { keep: vi.fn(async () => ({ state: 'ask' })), ask: vi.fn(async () => {}), end: vi.fn(async () => {}) };
});

it('does nothing at all on the web, and never has anything to ask', async () => {
  env.native = false;
  env.platform = 'web';
  expect(await keepWorkoutSession('k', 5)).toBe('off');
  await askForWorkoutAccess();
  await endWorkoutSession();
  expect(env.registered).toBe(0);
});

it('passes on what iOS answers', async () => {
  expect(await keepWorkoutSession('k', 5)).toBe('ask');
  expect(env.calls.keep).toHaveBeenCalledWith({ key: 'k', until: 5 });
  await askForWorkoutAccess();
  expect(env.calls.ask).toHaveBeenCalled();
  await endWorkoutSession();
  expect(env.calls.end).toHaveBeenCalled();
});

it('a failure is the same as no workout', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const no = () => vi.fn(async () => Promise.reject(new Error('no')));
  env.calls = { keep: no(), ask: no(), end: no() };
  expect(await keepWorkoutSession('k', 5)).toBe('off');
  await expect(askForWorkoutAccess()).resolves.toBeUndefined();
  await expect(endWorkoutSession()).resolves.toBeUndefined();
});

// Each of these fails only on a phone or in App Store Connect.
it('declares Health, and not the background mode Apple refuses on an iPhone', () => {
  expect(entitlements).toMatch(/<key>com\.apple\.developer\.healthkit<\/key>\s*<true\/>/);
  expect(appInfo).toContain('<key>NSHealthUpdateUsageDescription</key>');
  expect(appInfo).toContain('<key>NSHealthShareUsageDescription</key>');
  expect(appInfo).not.toContain('<string>workout-processing</string>');
  // Only Huddle Lower's build has it, added by the Fastfile (StepSound.swift).
  expect(appInfo).not.toContain('<string>audio</string>');
});
