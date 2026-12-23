import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The push adapter (phase 6): the invitation to follow a family routine. Web: nothing at all, so the
// invitation comes by email exactly as before. App: register only once iOS has said yes, ask only
// when told to, and open only a follow page from a tap.

const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on, getPlatform: () => (native.on ? 'ios' : 'web') },
}));

const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  register: vi.fn(),
  listeners: {},
}));
// Shaped like a real Capacitor plugin (a thenable Proxy), so returning it from an async function
// would hang this test the way it hung the rest alerts (notifications.js#plugin).
vi.mock('@capacitor/push-notifications', () => {
  const methods = {
    checkPermissions: plugin.checkPermissions,
    requestPermissions: plugin.requestPermissions,
    register: plugin.register,
    addListener: async (event, fn) => {
      plugin.listeners[event] = fn;
      return { remove: () => delete plugin.listeners[event] };
    },
  };
  const PushNotifications = new Proxy(methods, {
    get: (target, prop) => (prop in target ? target[prop] : () => Promise.reject(new Error(`no ${String(prop)}`))),
  });
  return { PushNotifications };
});

const api = vi.hoisted(() => ({ registerPushDevice: vi.fn(), forgetPushDevice: vi.fn() }));
vi.mock('../../api/pushDevices', () => api);

import entitlements from '../../../ios/App/App/App.entitlements?raw';
import appDelegate from '../../../ios/App/App/AppDelegate.swift?raw';
import project from '../../../ios/App/App.xcodeproj/project.pbxproj?raw';
import { forgetPushRegistration, listenForPushTaps, resetPushForTests, syncPushRegistration } from './push';

beforeEach(() => {
  vi.clearAllMocks();
  plugin.listeners = {};
  resetPushForTests();
  api.registerPushDevice.mockResolvedValue({});
  api.forgetPushDevice.mockResolvedValue({});
});
afterEach(() => {
  native.on = false;
});

describe('push on the web', () => {
  it('does nothing: the invitation comes by email', async () => {
    expect(await syncPushRegistration({ ask: true })).toBe(false);
    forgetPushRegistration();
    const stop = listenForPushTaps(vi.fn());
    stop();
    expect(plugin.checkPermissions).not.toHaveBeenCalled();
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(api.forgetPushDevice).not.toHaveBeenCalled();
  });
});

describe('push in the app', () => {
  beforeEach(() => {
    native.on = true;
  });

  it('registers when iOS already said yes, and tells the server the address', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    expect(await syncPushRegistration()).toBe(true);
    expect(plugin.register).toHaveBeenCalled();
    plugin.listeners.registration({ value: 'tok-1' });
    expect(api.registerPushDevice).toHaveBeenCalledWith({ token: 'tok-1', platform: 'ios' });
  });

  it('never asks iOS unless told to', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'prompt' });
    expect(await syncPushRegistration()).toBe(false);
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('asks when starting or joining a family routine, and registers on yes', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'prompt' });
    plugin.requestPermissions.mockResolvedValue({ receive: 'granted' });
    expect(await syncPushRegistration({ ask: true })).toBe(true);
    expect(plugin.register).toHaveBeenCalled();
  });

  it('forgets the address on sign-out, once', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    await syncPushRegistration();
    plugin.listeners.registration({ value: 'tok-2' });
    forgetPushRegistration();
    forgetPushRegistration();
    expect(api.forgetPushDevice).toHaveBeenCalledTimes(1);
    expect(api.forgetPushDevice).toHaveBeenCalledWith('tok-2');
  });

  it('a tap opens only a follow page, or what a trainer\'s reminder is about', async () => {
    const onPath = vi.fn();
    listenForPushTaps(onPath);
    await vi.waitFor(() => expect(plugin.listeners.pushNotificationActionPerformed).toBeDefined());
    const tap = (url) => plugin.listeners.pushNotificationActionPerformed({ notification: { data: { url } } });
    tap('/app/follow/g-1_x?person=42');
    tap('/app/log');
    tap('/app/routines');
    tap('/app/routines?start=5');
    tap('https://evil.example/');
    tap('/app/billing');
    tap('/app/follow/x?person=1&next=//evil');
    expect(onPath.mock.calls).toEqual([['/app/follow/g-1_x?person=42'], ['/app/log'], ['/app/routines']]);
  });
});

// The native half. Each missing piece fails silently: no address ever arrives, and every invitation
// goes by email instead.
describe('push in the iOS project', () => {
  it('asks for the push entitlement, production for Release (TestFlight, the App Store)', () => {
    expect(entitlements).toContain('<key>aps-environment</key>');
    expect(entitlements).toContain('<string>$(APS_ENVIRONMENT)</string>');
    expect(project.match(/APS_ENVIRONMENT = (\w+);/g)).toEqual([
      'APS_ENVIRONMENT = development;',
      'APS_ENVIRONMENT = production;',
    ]);
  });

  it('forwards the push address from the app delegate to the plugin', () => {
    expect(appDelegate).toContain('.capacitorDidRegisterForRemoteNotifications');
    expect(appDelegate).toContain('.capacitorDidFailToRegisterForRemoteNotifications');
  });
});

