// Says a few words aloud, in the device's own voice. Nothing is downloaded or sent anywhere.
//
// Web: the browser's own speech. It speaks only while Huddle is on screen, and iPhones allow it only after a tap,
// which is what `primeSpeech` is for. Safari turns music down for a moment while it talks; nothing can change that
// (WebKit bug 278598).
//
// App: the words are made into sound files first (ios/App/App/SpokenSounds.swift). On screen they play the way the
// beeps do (lib/cues.js), so they follow silent mode and leave music alone. On a locked phone the same file is the
// step alert's own sound (notifications.js), so iOS plays it and Huddle never does.
//
// Every failure is silence: the beep, the alert and the screen all say the same thing.
import { registerPlugin } from '@capacitor/core';
import { playSoundFile, primeCues } from '../cues';
import { isNativeApp, nativePlatform } from './platform';

// Registered on first use and only ever inside the App Store app. ⚠️ Never returned from an async
// function (native-apps.md: a plugin is a thenable Proxy, and awaiting one hangs forever).
let speech = null;
function plugin() {
  if (!speech) speech = registerPlugin('Speech');
  return speech;
}

const native = () => isNativeApp() && nativePlatform() === 'ios';
const browserVoice = () => (isNativeApp() || typeof window === 'undefined' ? null : (window.speechSynthesis ?? null));

/** Whether this device can speak at all. */
export const canSpeak = () => native() || browserVoice() != null;

// The words with a file ready: text -> file name.
const files = new Map();
// Counts what was asked for, so words that took too long never talk over newer ones.
let turn = 0;
let stop = null;
let quietAt = 0;
// Asked for last, so clearing out old files never takes the one about to play.
let saying = null;

/** Makes the files for these words, first ones first. Nothing to do in a browser. */
export async function prepareSpeech(texts) {
  if (!native()) return;
  try {
    const keep = saying == null || texts.includes(saying) ? texts : [...texts, saying];
    await plugin().keepOnly({ texts: keep });
    for (const text of files.keys()) if (!keep.includes(text)) files.delete(text);
    await Promise.all(texts.map(fileFor));
  } catch (error) {
    console.warn('[speech] could not prepare:', error?.message ?? error);
  }
}

async function fileFor(text) {
  if (!files.has(text)) {
    const { name } = await plugin().file({ text });
    if (name) files.set(text, name);
  }
  return files.get(text) ?? null;
}

/** The file that says this, or null while there is none. */
export const speechFile = (text) => files.get(text) ?? null;

/** Lets the browser speak later on, from inside a tap. */
export function primeSpeech() {
  const voice = browserVoice();
  if (!voice || voice.speaking || voice.pending) return;
  const silence = new SpeechSynthesisUtterance(' ');
  silence.volume = 0;
  voice.speak(silence);
}

// The most natural English voice that lives on the device, so it is the same with no signal: one the person
// downloaded, which Apple marks in its name, in their own accent if there is one.
//
// ⚠️ Otherwise null, which is the device's own usual voice. Never name that one: Apple marks a "default" in every
// accent and lists voices that aren't on the phone, and those say nothing. Only a browser that also has voices
// needing a signal (Chrome) is told to stay with the device's.
function bestVoice(voices, lang) {
  const rank = (v) => (/premium/i.test(v.name) ? 4 : /enhanced/i.test(v.name) ? 2 : 0) + (v.lang === lang ? 1 : 0);
  const own = voices.filter((v) => v.localService && v.lang.startsWith('en'));
  const [best] = own.filter((v) => rank(v) > 1).sort((a, b) => rank(b) - rank(a));
  if (best || voices.every((v) => v.localService)) return best ?? null;
  return own.find((v) => v.default) ?? null;
}

// How long a browser gets to start. A phone's first words can take over a second.
const START_MS = 4000;
// A voice this browser lists but doesn't speak with: not named again.
let nameless = false;

// Hands the words to the browser. Answers whether it began to speak, or nothing when they were taken back.
function say(voice, text, named) {
  const words = new SpeechSynthesisUtterance(text);
  words.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US';
  try {
    const best = named ? bestVoice(voice.getVoices(), words.lang) : null;
    if (best) words.voice = best;
  } catch {
    // Brave puts made-up voices in the list, against tracking: the usual voice, then.
  }
  return new Promise((resolve) => {
    // Off the screen it is kept quiet, which says nothing about the voice.
    const late = setTimeout(() => answer(document.visibilityState === 'visible' ? false : undefined), START_MS);
    const answer = (began) => {
      clearTimeout(late);
      resolve({ began, named: words.voice != null });
    };
    words.onstart = () => answer(true);
    words.onerror = ({ error }) => answer(error === 'canceled' || error === 'interrupted' ? undefined : false);
    // Safari may have put the page's own sound to sleep for this, and the next beep needs it.
    words.onend = () => {
      answer(true);
      quietAt = Date.now();
      primeCues();
    };
    voice.speak(words);
  });
}

/**
 * Says it, in place of whatever was being said. `delayMs` leaves room for a beep first.
 * Answers false when a browser didn't speak at all; nothing when that isn't known.
 */
export async function speak(text, { delayMs = 0 } = {}) {
  stopSpeaking();
  const mine = turn;
  saying = text;
  try {
    if (native()) {
      const name = await fileFor(text);
      if (!name || mine !== turn) return;
      const { data } = await plugin().read({ name });
      if (mine !== turn) return;
      const playing = await playSoundFile(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer, delayMs / 1000);
      if (mine === turn) stop = playing;
      else playing?.();
      return;
    }
    const voice = browserVoice();
    if (!voice) return;
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (mine !== turn) return;
    let said = await say(voice, text, !nameless);
    if (said.began === false && said.named && mine === turn) {
      nameless = true;
      voice.cancel();
      said = await say(voice, text, false);
    }
    if (mine !== turn) return;
    if (said.began !== false) return said.began;
    // Left waiting, it would hold up everything said after it.
    voice.cancel();
    return false;
  } catch (error) {
    console.warn('[speech] could not speak:', error?.message ?? error);
  }
}

export function stopSpeaking() {
  turn += 1;
  try {
    stop?.();
    const voice = browserVoice();
    if (voice?.speaking || voice?.pending) {
      quietAt = Date.now();
      voice.cancel();
    }
  } catch {
    // It had already stopped.
  }
  stop = null;
}

// How long after its last word the browser may still be giving the sound back.
const SETTLE_MS = 1500;

/** Whether the browser is speaking, or only just stopped: its own voice can take the sound from the page. */
export const isSpeaking = () => browserVoice()?.speaking === true || Date.now() - quietAt < SETTLE_MS;

// Test seam.
export function resetSpeechForTests() {
  files.clear();
  stop = null;
  quietAt = 0;
  saying = null;
  speech = null;
  nameless = false;
}
