import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ on: false, file: vi.fn(), read: vi.fn(), keepOnly: vi.fn(async () => ({})) }));
vi.mock('./platform', () => ({ isNativeApp: () => native.on, nativePlatform: () => (native.on ? 'ios' : 'web') }));
// Like the real one: a Proxy that answers every name, `then` included.
vi.mock('@capacitor/core', () => ({ registerPlugin: () => new Proxy({}, { get: (_, name) => native[name] ?? (() => new Promise(() => {})) }) }));
const playSoundFile = vi.hoisted(() => vi.fn());
vi.mock('../cues', () => ({ playSoundFile, primeCues: vi.fn() }));

import { canSpeak, isSpeaking, prepareSpeech, primeSpeech, resetSpeechForTests, speak, speechFile, stopSpeaking } from './speech';

let voice;
beforeEach(() => {
  native.on = false;
  native.file.mockReset().mockImplementation(async ({ text }) => ({ name: `say-${text}.wav` }));
  native.read.mockReset().mockResolvedValue({ data: btoa('abc') });
  playSoundFile.mockReset().mockResolvedValue(vi.fn());
  resetSpeechForTests();
  voice = { speaking: false, pending: false, speak: vi.fn((words) => words.onstart?.()), cancel: vi.fn(), getVoices: () => [] };
  vi.stubGlobal('speechSynthesis', voice);
  vi.stubGlobal('SpeechSynthesisUtterance', function Utterance(text) {
    this.text = text;
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('in a browser', () => {
  it("speaks with a voice that lives on the device, so it needs no signal", async () => {
    const cloud = { name: 'Cloud (Premium)', default: false, localService: false, lang: 'en-US' };
    const own = { name: 'Samantha', default: true, localService: true, lang: 'en-US' };
    voice.getVoices = () => [cloud, own];
    await speak('Next: Lunge');
    expect(voice.speak.mock.calls[0][0]).toMatchObject({ text: 'Next: Lunge', voice: own });
    expect(native.file).not.toHaveBeenCalled();
  });

  it('picks a better voice the person has downloaded, in their own accent if it can', async () => {
    const make = (name, lang, isDefault = false) => ({ name, lang, default: isDefault, localService: true });
    const [usual, enhanced, british, premium] = [
      make('Samantha', 'en-US', true),
      make('Evan (Enhanced)', 'en-US'),
      make('Serena (Premium)', 'en-GB'),
      make('Zoe (Premium)', 'en-US'),
    ];
    voice.getVoices = () => [usual, enhanced, british];
    await speak('Lunge');
    voice.getVoices = () => [usual, enhanced, british, premium];
    await speak('Lunge');
    expect(voice.speak.mock.calls.map(([words]) => words.voice)).toEqual([british, premium]);
  });

  it("leaves the usual voice to the phone, which lists ones it doesn't have", async () => {
    const make = (name, lang) => ({ name, lang, default: true, localService: true });
    voice.getVoices = () => [make('Karen', 'en-AU'), make('Samantha', 'en-US')];
    expect(await speak('Lunge')).toBe(true);
    expect(voice.speak.mock.calls[0][0].voice).toBeUndefined();
  });

  describe('when it doesn’t speak', () => {
    const premium = { name: 'Zoe (Premium)', lang: 'en-US', default: false, localService: true };
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('tries once more in the usual voice, and stays with that one', async () => {
      voice.getVoices = () => [premium];
      voice.speak.mockImplementationOnce((words) => words.onerror({ error: 'voice-unavailable' }));
      expect(await speak('Lunge')).toBe(true);
      await speak('Row');
      expect(voice.speak.mock.calls.map(([words]) => words.voice)).toEqual([premium, undefined, undefined]);
    });

    it('says so, and never holds up the next words', async () => {
      voice.speak.mockImplementation(() => {});
      const said = speak('Lunge');
      await vi.advanceTimersByTimeAsync(4000);
      expect(await said).toBe(false);
      expect(voice.cancel).toHaveBeenCalled();
    });

    it('doesn’t call it silence when newer words took over', async () => {
      voice.speak.mockImplementationOnce(() => {});
      const first = speak('Lunge');
      expect(await speak('Row')).toBe(true);
      voice.cancel.mockClear();
      await vi.advanceTimersByTimeAsync(4000);
      expect(await first).toBeUndefined();
      expect(voice.cancel).not.toHaveBeenCalled();
    });
  });

  it('is unlocked by a tap without a sound, and never talks over itself to do it', () => {
    primeSpeech();
    expect(voice.speak.mock.calls[0][0]).toMatchObject({ volume: 0 });
    voice.speaking = true;
    primeSpeech();
    expect(voice.speak).toHaveBeenCalledTimes(1);
  });

  it('counts as speaking until just after the last word', async () => {
    await speak('Lunge');
    expect(isSpeaking()).toBe(false);
    voice.speak.mock.calls[0][0].onend();
    expect(isSpeaking()).toBe(true);
  });

  it('can’t speak where the browser has no voice, and fails in silence', async () => {
    vi.stubGlobal('speechSynthesis', undefined);
    expect(canSpeak()).toBe(false);
    await expect(speak('Lunge')).resolves.toBeUndefined();
    expect(() => stopSpeaking()).not.toThrow();
  });
});

describe('in the iPhone app', () => {
  beforeEach(() => {
    native.on = true;
  });

  it('makes the files ahead, so a locked phone has them', async () => {
    expect(speechFile('Lunge')).toBe(null);
    await prepareSpeech(['Lunge', 'Row']);
    expect(native.keepOnly).toHaveBeenCalledWith({ texts: ['Lunge', 'Row'] });
    expect(speechFile('Lunge')).toBe('say-Lunge.wav');
  });

  it('plays the file the way a beep plays, never through the browser’s voice', async () => {
    await speak('Lunge', { delayMs: 400 });
    expect(playSoundFile).toHaveBeenCalledWith(expect.any(ArrayBuffer), 0.4);
    expect(voice.speak).not.toHaveBeenCalled();
  });

  it('never clears out the words it is about to say', async () => {
    await speak('Next: Row');
    await prepareSpeech(['Lunge']);
    expect(native.keepOnly).toHaveBeenLastCalledWith({ texts: ['Lunge', 'Next: Row'] });
  });

  it('drops words that took so long that others were asked for meanwhile', async () => {
    let made;
    native.file.mockImplementationOnce(() => new Promise((resolve) => (made = resolve)));
    const late = speak('Lunge');
    await speak('Row');
    made({ name: 'say-Lunge.wav' });
    await late;
    expect(playSoundFile).toHaveBeenCalledTimes(1);
  });

  it('is silent, and keeps the beep, when the phone could not make the file', async () => {
    native.file.mockResolvedValue({});
    await prepareSpeech(['Lunge']);
    await speak('Lunge');
    expect(speechFile('Lunge')).toBe(null);
    expect(playSoundFile).not.toHaveBeenCalled();
  });
});
