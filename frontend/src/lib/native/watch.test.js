import { beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ native: false, platform: 'web', calls: {}, registered: 0, token: 'token' }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => env.platform },
  // A Proxy that answers every name, `then` included, as a real Capacitor plugin does.
  registerPlugin: () => {
    env.registered += 1;
    return new Proxy({}, { get: (_, name) => (...args) => env.calls[name]?.(...args) ?? new Promise(() => {}) });
  },
}));
vi.mock('../../api/client', () => ({ getAuthToken: () => env.token }));

import { clearWatch, forgetWatchSets, listenForWatch, openOnWatch, publishToWatch } from './watch';

beforeEach(() => {
  env.native = true;
  env.platform = 'ios';
  env.token = 'token';
  env.calls = { held: vi.fn(async () => ({ held: '{"installed":true}' })), publish: vi.fn(async () => {}), forget: vi.fn(async () => {}), addListener: vi.fn(async () => ({ remove: vi.fn() })) };
});

it('does nothing at all on the web', async () => {
  env.native = false;
  const onChange = vi.fn();
  listenForWatch(onChange)();
  await publishToWatch({ login: '1:2', plan: {}, maySend: true });
  await forgetWatchSets(['a']);
  await clearWatch();
  openOnWatch();
  expect(env.registered).toBe(0);
  expect(onChange).not.toHaveBeenCalled();
});

it('reads what native holds at once, again on every change, and not after it is stopped', async () => {
  const onChange = vi.fn();
  const stop = listenForWatch(onChange);
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith({ installed: true }));
  await env.calls.addListener.mock.calls[0][1]();
  expect(onChange).toHaveBeenCalledTimes(2);
  stop();
  await env.calls.addListener.mock.calls[0][1]();
  expect(onChange).toHaveBeenCalledTimes(2);
});

it('hands over the plan with the sign-in native saves sets with, and nothing when signed out', async () => {
  await publishToWatch({ login: '1:2', plan: { v: 1 }, maySend: false });
  const sent = env.calls.publish.mock.calls[0][0];
  expect(sent).toMatchObject({ login: '1:2', plan: '{"v":1}', maySend: false });
  expect(JSON.parse(sent.auth)).toMatchObject({ token: 'token', api: expect.stringMatching(/\/api$/) });
  env.token = null;
  await publishToWatch({ login: '1:2', plan: {}, maySend: true });
  expect(env.calls.publish).toHaveBeenCalledTimes(1);
});

it('a failure is only a warning', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  env.calls.publish = vi.fn(async () => Promise.reject(new Error('no')));
  await expect(publishToWatch({ login: '1:2', plan: {}, maySend: true })).resolves.toBeUndefined();
});
