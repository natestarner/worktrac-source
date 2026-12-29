import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ native: false, platform: 'web', calls: {}, registered: 0 }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => env.platform },
  // A Proxy that answers every name, `then` included, as a real Capacitor plugin does.
  registerPlugin: () => {
    env.registered += 1;
    return new Proxy({}, { get: (_, name) => (...args) => env.calls[name]?.(...args) ?? new Promise(() => {}) });
  },
}));

import { clearWidgets, hasWidgets, setWidgetWeeks } from './widgets';

beforeEach(() => {
  env.calls = { setWeeks: vi.fn(async () => {}), clear: vi.fn(async () => {}) };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('does nothing on the web', async () => {
  Object.assign(env, { native: false, platform: 'web' });
  await setWidgetWeeks([]);
  await clearWidgets();
  expect([hasWidgets(), env.registered]).toEqual([false, 0]);
});

it('hands the weeks to the app as one piece, and forgets them', async () => {
  Object.assign(env, { native: true, platform: 'ios' });
  await setWidgetWeeks([{ id: '7', name: 'Alex' }]);
  expect(env.calls.setWeeks).toHaveBeenCalledWith({ weeks: '{"people":[{"id":"7","name":"Alex"}]}' });
  await clearWidgets();
  expect(env.calls.clear).toHaveBeenCalled();
});

it('never throws when iOS refuses', async () => {
  Object.assign(env, { native: true, platform: 'ios' });
  env.calls = { setWeeks: vi.fn(async () => Promise.reject(new Error('no'))), clear: vi.fn(async () => Promise.reject(new Error('no'))) };
  await expect(setWidgetWeeks([])).resolves.toBeUndefined();
  await expect(clearWidgets()).resolves.toBeUndefined();
});
