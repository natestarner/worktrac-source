import { beforeEach, expect, it, vi } from 'vitest';
import appInfo from '../../../ios/App/App/Info.plist?raw';

const env = vi.hoisted(() => ({ native: false, platform: 'web', calls: {}, registered: 0 }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => env.platform },
  // A Proxy that answers every name, `then` included, as a real Capacitor plugin does.
  registerPlugin: () => {
    env.registered += 1;
    return new Proxy({}, { get: (_, name) => (...args) => env.calls[name]?.(...args) ?? new Promise(() => {}) });
  },
}));

import { askForHealthAccess, healthAccess, saveToHealth } from './health';

const WORKOUT = { id: 'huddle-workout-5', from: 1, to: 2 };

beforeEach(() => {
  env.native = true;
  env.platform = 'ios';
  env.calls = {
    access: vi.fn(async () => ({ access: 'ask' })),
    ask: vi.fn(async () => ({ access: 'allowed' })),
    save: vi.fn(async () => ({ result: 'saved' })),
  };
});

it('offers nothing and saves nothing on the web', async () => {
  env.native = false;
  env.platform = 'web';
  expect(await healthAccess()).toBe('none');
  expect(await askForHealthAccess()).toBe('none');
  expect(await saveToHealth(WORKOUT)).toBe('later');
  expect(env.registered).toBe(0);
});

it('passes on what iOS answers', async () => {
  expect(await healthAccess()).toBe('ask');
  expect(await askForHealthAccess()).toBe('allowed');
  expect(await saveToHealth(WORKOUT)).toBe('saved');
  expect(env.calls.save).toHaveBeenCalledWith(WORKOUT);
});

it('a failure never counts as saved', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const no = () => vi.fn(async () => Promise.reject(new Error('no')));
  env.calls = { access: no(), ask: no(), save: no() };
  expect(await healthAccess()).toBe('none');
  expect(await askForHealthAccess()).toBe('ask');
  expect(await saveToHealth(WORKOUT)).toBe('later');
});

it("tells iOS's permission page that workouts can be saved", () => {
  expect(appInfo).toContain('it also saves your finished workouts');
  expect(appInfo).not.toContain("doesn't save anything");
});
