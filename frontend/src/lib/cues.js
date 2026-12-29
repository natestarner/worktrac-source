// The timed routine player's beeps (phase 4): a 3-2-1 before each change, a higher "go" at it, and a
// soft double beep halfway through a long step. With a haptic at each change (lib/haptics.js's
// 'cue'), since a beep may not be heard over music or in a pocket.
//
// ## Over music, never instead of it
//
// The beeps are synthesised with Web Audio, and the page's audio session is set to "ambient" where
// the browser has `navigator.audioSession` (Safari 16.4+, so the App Store app's WKWebView): ambient
// audio MIXES with whatever else is playing, so Spotify or Apple Music keeps going at its own volume.
// The trade-off, accepted with Nate (Dec 7): ambient sound obeys the ringer switch, so a phone on
// silent plays no beeps; the haptic still fires. Where `audioSession` is missing, the browser's own
// default applies (desktop browsers mix anyway).
//
// ## Unlocked by a tap
//
// iOS starts an AudioContext only inside a user gesture, so `primeCues()` is called from the taps
// that start or resume the player. Until then every beep is silence. The App Store app needs no tap.
//
// ⚠️ Locking the phone suspends the context, and nothing but a resume wakes it. So the player calls
// `primeCues()` again whenever Huddle is back on screen: without that, every beep stayed silent after a
// lock until the next button (Nate, 2026-12-24).
//
// ## Interrupted
//
// A phone call or Siri takes the audio session away from the page: WebKit then reports the context's
// state as "interrupted" (a WebKit-only value). `onInterrupted` is how the player pauses itself for
// one (the plan's "Phone call or Siri").
//
// ⚠️ Locking the phone is "interrupted" too, and must NOT pause the run: a locked phone keeps the clock
// and the step alerts going. The two look the same at first, and iOS doesn't always tell the page that it
// is hidden before it takes the sound, so a lock sometimes paused the routine (Nate, 2026-12-29). So the
// player is told only when the sound is still gone a moment later with Huddle still on screen.
//
// Everything here is decoration: every failure is silence, and nothing may depend on a beep.

let context = null;
const interruptListeners = new Set();
const CONFIRM_MS = 1000;
// A timer this late slept through a lock.
const LATE_MS = 2000;
let confirming = null;

const forgetInterruption = () => {
  clearTimeout(confirming);
  confirming = null;
};

function confirmInterruption() {
  forgetInterruption();
  if (document.visibilityState !== 'visible') return;
  const since = Date.now();
  document.addEventListener('visibilitychange', forgetInterruption, { once: true });
  confirming = setTimeout(() => {
    document.removeEventListener('visibilitychange', forgetInterruption);
    if (Date.now() - since > LATE_MS || context?.state !== 'interrupted') return;
    interruptListeners.forEach((fn) => fn());
  }, CONFIRM_MS);
}

function AudioContextClass() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext ?? window.webkitAudioContext ?? null;
}

function setAmbient() {
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession) navigator.audioSession.type = 'ambient';
  } catch {
    // Older WebKit: the default session applies.
  }
}

// Call from a tap, and on coming back to the screen. Creates (or wakes) the context that every beep plays through.
export function primeCues() {
  try {
    const Ctor = AudioContextClass();
    if (!Ctor) return;
    setAmbient();
    if (!context) {
      context = new Ctor();
      context.onstatechange = () => {
        if (context?.state === 'interrupted') confirmInterruption();
      };
    }
    // A resume the browser refuses (no gesture yet) leaves the context suspended; playCue then
    // returns false and the run goes on silently. Nothing is written, so nothing can be lost.
    if (context.state !== 'running') context.resume?.().catch(() => {});
  } catch {
    // No Web Audio here: every cue is skipped, the clock is unaffected.
    context = null;
  }
}

// Subscribes to "the audio session was taken away" (a call, Siri; never a lock). Returns the unsubscribe.
export function onInterrupted(fn) {
  interruptListeners.add(fn);
  return () => interruptListeners.delete(fn);
}

function tone(frequency, startOffset, duration, gain = 0.25) {
  const osc = context.createOscillator();
  const amp = context.createGain();
  const t = context.currentTime + startOffset;
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, t);
  // A short ramp each side: a bare square edge clicks.
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(amp).connect(context.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

const SHAPES = {
  tick: [[880, 0, 0.12]],
  go: [[1320, 0, 0.32, 0.3]],
  half: [
    [660, 0, 0.1, 0.18],
    [660, 0.16, 0.1, 0.18],
  ],
};

// Plays one cue ('tick' | 'go' | 'half'). Returns whether a sound was started, for tests only.
export function playCue(kind) {
  try {
    if (context?.state !== 'running') {
      // Put to sleep by a locked phone, or never started (a routine picked up after a relaunch). Too late
      // for this beep, in time for the next.
      primeCues();
      return false;
    }
    const shape = SHAPES[kind];
    if (!shape) return false;
    for (const [frequency, offset, duration, gain] of shape) tone(frequency, offset, duration, gain);
    return true;
  } catch {
    // A beep that fails to schedule is a missed beep, never a missed step: the clock runs on its own.
    return false;
  }
}

// Words that had to wait this long for the sound to wake are old news.
const OLD_WORDS_MS = 1000;

// Plays a sound file's bytes through the same context as the beeps, so it follows silent mode and mixes with
// music as they do. Answers how to stop it, or null when nothing plays.
export async function playSoundFile(bytes, delaySeconds = 0) {
  if (context?.state !== 'running') {
    primeCues();
    if (!context) return null;
    const asked = Date.now();
    await context.resume();
    if (Date.now() - asked > OLD_WORDS_MS) return null;
  }
  const buffer = await context.decodeAudioData(bytes);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start(context.currentTime + delaySeconds);
  return () => source.stop();
}

// Test seam: forget the context between tests.
export function resetCuesForTests() {
  forgetInterruption();
  context = null;
  interruptListeners.clear();
}
