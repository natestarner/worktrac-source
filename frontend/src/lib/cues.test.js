import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { playCue, primeCues, resetCuesForTests } from './cues';

let context;
class FakeContext {
  constructor() {
    context = this;
    this.state = 'running';
    this.currentTime = 0;
    this.started = 0;
  }
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  createOscillator() {
    return { frequency: { setValueAtTime() {} }, connect: (to) => to, start: () => (this.started += 1), stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to) => to };
  }
}

beforeEach(() => {
  resetCuesForTests();
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => vi.unstubAllGlobals());

it('beeps again after a locked phone put the sound to sleep', () => {
  primeCues();
  expect(playCue('tick')).toBe(true);
  context.state = 'suspended';
  expect(playCue('tick')).toBe(false); // this one is lost, and wakes it
  expect(playCue('tick')).toBe(true);
  expect(context.started).toBe(2);
});

// Nate, 2026-12-07: over music, never instead of it, and silent on a phone that is on silent.
it('beeps as ambient sound, which mixes with music and obeys silent mode', () => {
  const audioSession = { type: 'auto' };
  vi.stubGlobal('navigator', { audioSession });
  primeCues();
  expect(audioSession.type).toBe('ambient');
});

it('starts by itself for a routine picked up after a relaunch', () => {
  playCue('tick');
  expect(playCue('go')).toBe(true);
});
