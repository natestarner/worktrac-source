import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ native: false, platform: 'web', calls: {}, registered: 0 }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native, getPlatform: () => env.platform },
  // A Proxy that answers every name, `then` included, as a real Capacitor plugin does.
  registerPlugin: () => {
    env.registered += 1;
    return new Proxy({}, { get: (_, name) => (...args) => env.calls[name]?.(...args) ?? new Promise(() => {}) });
  },
}));

import { clearVoiceRoutines, listenForVoiceStarts, setVoiceRoutines, showSiriSetup, voiceStartAppName } from './shortcuts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let waiting; // the start Siri asked for, as the native inbox holds it
let nudge; // the native event's listener
beforeEach(() => {
  env.native = true;
  env.platform = 'ios';
  waiting = null;
  nudge = null;
  env.calls = {
    setRoutines: vi.fn(async () => {}),
    getInfo: vi.fn(async () => ({ appName: 'Huddle' })),
    takeStartRequest: vi.fn(async () => {
      const taken = waiting;
      waiting = null;
      return taken ? { routineId: taken } : {};
    }),
    addListener: vi.fn(async (_event, fn) => {
      nudge = fn;
      return { remove: vi.fn() };
    }),
    showSiriSetup: vi.fn(async () => {}),
  };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('on the web', () => {
  it('does nothing at all', async () => {
    env.native = false;
    env.platform = 'web';
    const before = env.registered;
    await setVoiceRoutines([{ id: 1, name: 'Upper Push' }]);
    clearVoiceRoutines();
    await expect(voiceStartAppName()).resolves.toBeNull();
    await showSiriSetup();
    const stop = listenForVoiceStarts(vi.fn());
    await settle();
    stop();
    expect(env.registered).toBe(before);
    for (const call of Object.values(env.calls)) expect(call).not.toHaveBeenCalled();
  });
});

describe('in the iPhone app', () => {
  it('hands Siri the names, ids as text', async () => {
    await setVoiceRoutines([{ id: 4, name: 'Upper Push', detail: 'Timed' }, { id: 5, name: 'Legs' }]);
    expect(env.calls.setRoutines).toHaveBeenCalledWith({
      routines: [{ id: '4', name: 'Upper Push', detail: 'Timed' }, { id: '5', name: 'Legs', detail: '' }],
    });
  });

  it('forgets them on sign-out', () => {
    clearVoiceRoutines();
    expect(env.calls.setRoutines).toHaveBeenCalledWith({ routines: [] });
  });

  it('delivers a start asked for before the page was listening, once', async () => {
    waiting = '4';
    const onStart = vi.fn();
    const stop = listenForVoiceStarts(onStart);
    await settle();
    nudge(); // the event for the same request arriving late
    await settle();
    expect(onStart.mock.calls).toEqual([['4']]);
    stop();
  });

  it('delivers one asked for while the app is open', async () => {
    const onStart = vi.fn();
    const stop = listenForVoiceStarts(onStart);
    await settle();
    waiting = '5';
    nudge();
    await settle();
    expect(onStart.mock.calls).toEqual([['5']]);
    stop();
  });

  it('looks again on coming back to the front, in case the event was lost', async () => {
    const onStart = vi.fn();
    const stop = listenForVoiceStarts(onStart);
    await settle();
    waiting = '5';
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(onStart.mock.calls).toEqual([['5']]);
    stop();
  });

  it('delivers nothing once stopped', async () => {
    const onStart = vi.fn();
    const stop = listenForVoiceStarts(onStart);
    await settle();
    stop();
    waiting = '5';
    nudge();
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('opens the Siri setup sheet, and a failure to is not an error on screen', async () => {
    await showSiriSetup();
    expect(env.calls.showSiriSetup).toHaveBeenCalledTimes(1);
    env.calls.showSiriSetup.mockRejectedValue(new Error('no such plugin'));
    await expect(showSiriSetup()).resolves.toBeUndefined();
  });

  it('says there is no Siri start on an iPhone too old for it, or when the plugin fails', async () => {
    env.calls.getInfo.mockResolvedValue({});
    await expect(voiceStartAppName()).resolves.toBeNull();
    env.calls.getInfo.mockRejectedValue(new Error('no such plugin'));
    await expect(voiceStartAppName()).resolves.toBeNull();
    env.calls.setRoutines.mockRejectedValue(new Error('disk full'));
    await expect(setVoiceRoutines([])).resolves.toBeUndefined();
  });
});

// Nate, 2026-12-26, after saying "open" without thinking and landing on Log with nothing started.
it('hears "Start" and "Open" the same way, and offers no other phrase', () => {
  const swift = readFileSync('ios/App/App/RoutineShortcuts.swift', 'utf8');
  const phrases = [...swift.matchAll(/"(\w+) \\\(\\\.\$routine\) in \\\(\.applicationName\)"/g)].map((match) => match[1]);
  expect(phrases).toEqual(['Start', 'Open']);
});
