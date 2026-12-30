// Every movement the app draws in code: one clock for a whole moment, over the Web Animations the browser runs itself.
//
// The rules (docs/architecture/motion.md): it is decoration, so it never throws, never takes a tap, never holds one
// back, and leaves the page exactly as React drew it. With Reduce Motion, or no Web Animations (jsdom), nothing runs.

export const OUT = 'cubic-bezier(.2,0,0,1)';
export const IN = 'cubic-bezier(.55,0,.9,.35)';
export const SPRING = 'cubic-bezier(.34,1.56,.64,1)';
export const SOFT = 'cubic-bezier(.3,1.25,.5,1)';
export const easeOut = (x) => 1 - (1 - x) ** 3;
export const easeInOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

export const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const canMove = () => typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function' && !reducedMotion();

// One Web Animation, or null where nothing should move.
export function animate(el, keyframes, options) {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return null;
  return el.animate(keyframes, options);
}

// Several movements on one clock, in its own milliseconds: `slower` stretches the whole of it.
export class Play {
  constructor(slower = 1) {
    this.slower = slower;
    this.now = 0;
    this.end = 0;
    this.moves = [];
    this.steps = [];
    this.undos = [];
    this.over = false;
  }

  // `at` counts from the start of the moment. An element holds its first frame while it waits and keeps nothing after,
  // unless `fill` says otherwise.
  move(el, frames, { at = 0, d = 280, ease, fill = 'backwards', pseudo } = {}) {
    if (!el) return;
    // Two frames ease as one movement; more than two each ease on their own.
    const eased = ease || frames.length < 3 ? frames : frames.map((f) => ({ easing: 'ease-in-out', ...f }));
    const anim = el.animate(eased, {
      delay: at - this.now,
      duration: d,
      easing: ease ?? (frames.length > 2 ? 'linear' : OUT),
      fill,
      ...(pseudo && { pseudoElement: pseudo }),
    });
    anim.playbackRate = 1 / this.slower;
    this.moves.push(anim);
    this.end = Math.max(this.end, at + d);
  }

  // Arrive from somewhere, into the place the page already gives it.
  from(el, frame, options) {
    this.move(el, [frame, { opacity: 1, transform: 'none' }], options);
  }

  // Anything that isn't a style: a counting number.
  tween(at, d, step, ease = (x) => x) {
    this.steps.push({ at, d, step: (p) => step(ease(p)) });
    this.end = Math.max(this.end, at + d);
  }

  when(time, step) {
    this.steps.push({ at: time, d: 0, step });
    this.end = Math.max(this.end, time);
  }

  // A node of this moment's own, gone when it ends.
  add(parent, node) {
    parent.append(node);
    this.undo(() => node.remove());
    return node;
  }

  undo(step) {
    this.undos.push(step);
  }

  tick(time) {
    for (const s of this.steps) {
      if (s.done || time < s.at) continue;
      const p = s.d ? Math.min(1, (time - s.at) / s.d) : 1;
      s.done = p === 1;
      this.now = s.d ? time : s.at;
      s.step(p);
    }
    this.now = time;
  }

  run() {
    const started = performance.now();
    const frame = (now) => {
      if (this.over) return;
      try {
        this.tick(Math.max(0, now - started) / this.slower);
      } catch {
        this.stop();
        return;
      }
      if (this.now > this.end + 60) this.stop();
      else this.frame = requestAnimationFrame(frame);
    };
    this.frame = requestAnimationFrame(frame);
  }

  stop() {
    if (this.over) return;
    this.over = true;
    cancelAnimationFrame(this.frame);
    for (const step of [...this.moves.map((m) => () => m.cancel()), ...this.undos.reverse()]) {
      try {
        step();
      } catch {
        // Its element has gone, and what it would put back went with it.
      }
    }
  }
}

// Whatever is playing, so a moment that takes a picture of the page can have it as it will end.
const playing = new Set();
export const settle = () => playing.forEach((play) => play.stop());

// Play a moment, and return the way to stop it. `compose(play)` sets it up; if it can't, the page is simply as drawn.
export function playMotion(compose, { slower = 1 } = {}) {
  if (!canMove()) return () => {};
  const play = new Play(slower);
  playing.add(play);
  play.undo(() => playing.delete(play));
  try {
    compose(play);
    play.run();
  } catch {
    play.stop();
  }
  return () => play.stop();
}

export function node(className, style = {}, dataset = {}) {
  const el = document.createElement('span');
  el.className = className;
  Object.assign(el.style, style);
  Object.assign(el.dataset, dataset);
  return el;
}

// A picture of something as it stands, for the moment it takes to leave: nobody can touch it, read it or find it.
const UNIQUE = ['id', 'role', 'aria-modal', 'aria-label', 'aria-labelledby', 'data-modal-panel', 'data-modal-header', 'data-scroll-lock', 'data-testid', 'data-autofocus'];

export function still(el) {
  const copy = el.cloneNode(true);
  for (const part of [copy, ...copy.querySelectorAll('*')]) for (const name of UNIQUE) part.removeAttribute(name);
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  return copy;
}

// Where something sits inside `base`, in the page's own pixels.
export function boxIn(el, base) {
  const a = el.getBoundingClientRect();
  const b = base.getBoundingClientRect();
  const x = a.left - b.left;
  const y = a.top - b.top;
  return { x, y, w: a.width, h: a.height, cx: x + a.width / 2, cy: y + a.height / 2, r: x + a.width, b: y + a.height };
}

// A quick swell in place.
export function swell(play, el, at, scale = 1.08, d = 200) {
  play.move(el, [{ transform: 'none' }, { transform: `scale(${scale})`, offset: 0.35 }, { transform: 'none' }], { at, d, ease: 'ease-out', fill: 'none' });
}

// A number at the start of some text counts up to itself: "18", "12 workouts", "1,818.6". Anything else ("1:12", a
// number written another way in this language) stays as it is. If the page changes the text meanwhile, the page wins.
// A step smaller than `least` isn't worth counting: "0 exercise" reads as a mistake before it reads as a start.
const NUMBER = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d.,:])/;
const isPlain = () => new Intl.NumberFormat().format(1000.5) === '1,000.5';

export function countIn(play, el, { at = 0, d = 400, from = 0, least = 0, ease = easeOut } = {}) {
  const text = el && [...el.childNodes].find((n) => n.nodeType === 3 && NUMBER.test(n.data));
  if (!text || !isPlain()) return;
  const final = text.data;
  const [whole] = final.match(NUMBER);
  const rest = final.slice(whole.length);
  const to = Number(whole.replaceAll(',', ''));
  if (Math.abs(to - from) < least) return;
  const places = (whole.split('.')[1] ?? '').length;
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: whole.includes(',') });
  let shown = final;
  const show = (words) => {
    if (text.data === shown) text.data = shown = words;
  };
  show(format.format(from) + rest);
  play.tween(at, d, (q) => show(q === 1 ? final : format.format(from + (to - from) * q) + rest), ease);
  play.undo(() => show(final));
}
