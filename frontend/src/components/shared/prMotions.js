import { formatRestTime } from '../../utils/datetime';
import { formatWhole } from '../../utils/formatSet';
import { IN, SOFT, SPRING, animate, boxIn, easeInOut, easeOut, node, swell } from '../../lib/motion';

// How a "New PR!" card arrives (Nate, 2026-12-29): every kind of record has its own movement, in two or three versions
// taken at random, and the biggest is kept for a best that stood for months. All of them were chosen from the samples
// Nate saw; docs/architecture/motion.md has the list and the reasons.
//
// The rules they all keep:
//   - It ends as NewPrCard drew it, to the pixel. Everything added here is gone by then.
//   - The number is cream until it passes the old best, and amber from then on. It never shows a best that isn't one.
//   - Nice, Escape and a tap work from the first frame: the card is up and whole, and only its insides move.

// Each runs about a third longer than it was first drawn, as Nate asked. The card itself still comes up at once.
export const PR_PACE = 1.3;

// A best that stood this long gets the big one.
export const STOOD_DAYS = 60;

const HUES = ['amber', 'orange', 'rust', 'cream'];

// ── The card, measured ──────────────────────────────────────────────

const decimals = (n) => Math.min(2, (String(n).split('.')[1] ?? '').length);

// The number while it counts, written the way the card writes it.
export function countText(kind, places) {
  if (kind === 'seconds' || kind === 'pace') return (n) => formatRestTime(Math.max(0, Math.round(n)));
  if (kind === 'total') return formatWhole;
  if (kind === 'reps') return (n) => String(Math.round(n));
  return (n) => n.toFixed(places);
}

function measure(play, scrim, { arrival, climb }) {
  const $ = (s) => scrim.querySelector(s);
  const front = $('.pr-card-front');
  const num = front.querySelector('.pr-card-number');
  const digits = num.querySelector('.pr-card-digits');
  const pic = front.querySelector('.pr-card-picture');
  const sky = $('.confetti-fall');
  const [under, over] = front.querySelectorAll('.pr-fx');
  const { kind, was, to, lowerIsBetter, totals } = arrival;
  const text = countText(kind, Math.max(decimals(to), was == null ? 0 : decimals(was)));
  const final = digits.textContent;
  const past = (v) => was == null || (lowerIsBetter ? v < was : v > was);
  const n = boxIn(num, front);
  const s = boxIn(front, sky);
  const c = {
    front, num, digits, pic, sky, under, over, final, was, to, counted: 0, climb, totals, text, past, lowerIsBetter,
    card: $('.pr-card'),
    symbol: front.querySelector('.pr-card-symbol--lead'),
    unit: num.querySelector('.pr-card-unit')?.textContent ?? '',
    n,
    p: boxIn(pic, front),
    W: front.offsetWidth,
    H: front.offsetHeight,
    onSky: (x, y) => [s.x + x, s.y + y],
  };
  // The picture over the number, both in the middle: everywhere but a phone on its side.
  c.upright = Math.abs(n.cx - c.W / 2) < 3 && c.p.b < n.y;
  c.room = c.H - n.b;
  c.show = (words, isPast) => {
    digits.textContent = words;
    num.classList.toggle('pr-fx-before', !isPast);
  };
  c.set = (v) => c.show(v === to ? final : text(v), past(v));
  c.count = (a, b, at, d, ease = easeOut) => {
    c.counted = Math.max(c.counted, at + d);
    play.tween(at, d, (q) => c.set(q === 1 ? b : a + (b - a) * q), ease);
  };
  c.last = () => c.show(final, true);
  play.undo(c.last);
  // The number drawn again over the card: the old best, or the light that crosses the new one. Drawn by CSS from
  // data attributes, so there is only ever one number to read, for a screen reader and for a test.
  c.again = (words, className) => {
    const g = node(`${num.className} ${className}`, { top: `${n.y}px`, height: `${n.h}px`, left: `${n.x}px`, width: `${n.w}px` });
    g.append(node('pr-card-digits', {}, { text: words }), node('pr-card-unit', {}, { text: c.unit }));
    return play.add(over, g);
  };
  c.draw = (className, style) => play.add(under, node(className, style));
  play.move(c.card, [{ opacity: 0, transform: 'translateY(26px) scale(.97)' }, { opacity: 1, transform: 'none' }], { d: 300 / PR_PACE });
  return c;
}

// ── Confetti ────────────────────────────────────────────────────────

// Fixed "random" numbers, so two devices look alike.
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Pieces thrown from where `aim` says: each flies, slows in the air, turns, and fades on its way down. They never
// outstay the moment, or lie over the words once it is time to read them.
const HOLD = 1;
const FADE = 0.7;
function toss(play, c, at, count, aim, { seed = 7, g = 1500, drag = 1.9 } = {}) {
  const random = dice(seed);
  const height = c.sky.offsetHeight;
  const wide = c.sky.offsetWidth / 390;
  // A bigger screen gets more pieces and a harder throw, so they still reach across it.
  const reach = Math.min(2.2, Math.max(1, wide));
  const lift = Math.min(1.35, Math.max(0.8, Math.sqrt(height / 760)));
  const fall = g / drag;
  for (let i = 0; i < count * Math.min(1.5, Math.max(1, wide)); i++) {
    const { x, y, vx, vy } = aim(i, random);
    const piece = node(`confetti-piece confetti-piece--${HUES[i % 4]}${i % 5 === 0 ? ' confetti-piece--round' : ''}`);
    piece.style.setProperty('--size', 0.65 + random() * 0.7);
    play.add(c.sky, piece);
    const turn = random() * 360;
    const spin = (random() < 0.5 ? -1 : 1) * (200 + random() * 500);
    const flown = (t) => (1 - Math.exp(-drag * t)) / drag;
    const down = (t) => y + (vy * lift - fall) * flown(t) + fall * t;
    let end = 1.2;
    while (down(end) < height + 30 && end < HOLD + FADE) end += 0.05;
    const frames = Array.from({ length: 17 }, (_, k) => {
      const t = (k / 16) * end;
      const flip = 0.35 + 0.65 * Math.abs(Math.cos(t * (3 + (i % 5))));
      return {
        offset: 0.001 + (k / 16) * 0.999,
        opacity: Math.min(1, Math.max(0, (HOLD + FADE - t) / FADE)).toFixed(2),
        transform: `translate(${(x + vx * reach * flown(t)).toFixed(1)}px,${down(t).toFixed(1)}px) rotate(${(turn + spin * t).toFixed(0)}deg) scaleX(${flip.toFixed(2)})`,
      };
    });
    play.move(piece, [{ offset: 0, opacity: 0, transform: frames[0].transform }, ...frames], {
      at: at + random() * 50, d: (end * 1120) / PR_PACE, ease: 'linear', fill: 'both',
    });
  }
}

const THROW = {
  up: (play, c, at, count = 56) => {
    const [x, y] = c.onSky(c.p.cx, c.p.cy);
    toss(play, c, at, count, (i, r) => ({ x, y, vx: (r() - 0.5) * 1150, vy: -350 - r() * 950 }));
  },
  dust: (play, c, at) =>
    toss(play, c, at, 44, (i, r) => {
      const side = i % 2 ? 1 : -1;
      const [x, y] = c.onSky(side > 0 ? c.W + 6 : -6, c.n.b + 96);
      return { x, y, vx: -side * (r() * 520 - 120), vy: -500 - r() * 1150 };
    }, { g: 1700 }),
  sides: (play, c, at, count = 56) => {
    const [, y] = c.onSky(0, c.n.cy);
    const right = c.sky.offsetWidth + 10;
    toss(play, c, at, count, (i, r) => {
      const side = i % 2 ? 1 : -1;
      return { x: side > 0 ? -10 : right, y: y + 120, vx: side * (250 + r() * 700), vy: -700 - r() * 900 };
    });
  },
  along: (play, c, at) => {
    const [, y] = c.onSky(0, c.n.cy);
    toss(play, c, at, 44, (i, r) => ({ x: -14, y: y + 60 - r() * 120, vx: 350 + r() * 1300, vy: -900 * r() - 250 }));
  },
  tip: (play, c, at, top) => {
    const [x, y] = c.onSky(c.W - 26, top);
    toss(play, c, at, 56, (i, r) => ({ x, y, vx: -r() * 1300 + 180, vy: -300 - r() * 950 }));
  },
};

// ── What every version shares ───────────────────────────────────────

// The moment the record falls: the symbol, the gain and the other records arrive, the resting pieces spread out from
// the drawing, light opens behind it, a glint crosses the new number, and a last few pieces drift down.
function beat(play, c, at) {
  const { front, p, under } = c;
  play.move(c.symbol, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { at: at - 40, d: 340, ease: SPRING });
  play.from(front.querySelector('.pr-card-gain'), { opacity: 0, transform: 'translateY(8px)' }, { at: at + 60, d: 260 });
  play.move(front.querySelector('.pr-card-others'), [{ opacity: 0 }, { opacity: 1 }], { at: at + 110, d: 160 });
  front.querySelectorAll('.pr-card-others li').forEach((row, i) => {
    play.from(row, { opacity: 0, transform: 'translateY(10px)' }, { at: at + 130 + i * 80, d: 260 });
    play.move(row.querySelector('.pr-card-symbol'), [{ transform: 'scale(.3)' }, { transform: 'none' }], { at: at + 170 + i * 80, d: 320, ease: SPRING });
  });
  front.parentElement.querySelectorAll('.pr-card-still .confetti-piece').forEach((piece, i) => {
    const b = boxIn(piece, front);
    play.move(piece, [{ transform: `translate(${p.cx - b.cx}px,${p.cy - b.cy}px) scale(.2)` }, { transform: piece.style.transform }], { at: at + (i % 4) * 18, d: 460, ease: SOFT });
  });

  const half = p.w * 1.2;
  const bloom = node('pr-fx-bloom', { left: `${p.cx - half}px`, top: `${p.cy - half}px`, width: `${half * 2}px`, height: `${half * 2}px` });
  play.add(under, bloom);
  play.move(bloom, [{ opacity: 0, transform: 'scale(.45)' }, { opacity: 1, transform: 'scale(.85)', offset: 0.28 }, { opacity: 0, transform: 'scale(1.15)' }], { at: at - 60, d: 900, fill: 'both' });
  swell(play, c.pic, at - 40, 1.045, 420);
  // Once the number has settled: over one still counting, the light would show a second number.
  const lit = Math.max(at + 170, c.counted + 20);
  play.when(lit, () => {
    const glint = c.again(c.final, 'pr-fx-again pr-fx-glint');
    play.move(glint, [{ backgroundPosition: '130% 0' }, { backgroundPosition: '-30% 0' }], { at: lit, d: 620, ease: 'cubic-bezier(.4,0,.4,1)', fill: 'both' });
  });
  const wide = c.sky.offsetWidth;
  toss(play, c, at + 260, 16, (i, r) => ({ x: r() * wide, y: -16 - r() * 40, vx: (r() - 0.5) * 90, vy: 30 + r() * 80 }), { seed: 23, g: 900, drag: 2.4 });
}

function jolt(play, c, at, y) {
  play.move(c.card, [{ transform: 'none' }, { transform: `translateY(${y}px)`, offset: 0.22 }, { transform: `translateY(${-y / 4}px)`, offset: 0.6 }, { transform: 'none' }], { at, d: 300, ease: 'ease-out' });
}

const leave = (play, el, at, d = 200, how = {}) => play.move(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, ...how }], { at, d, fill: 'forwards' });

const SVG = 'http://www.w3.org/2000/svg';
function drawing(play, c, className, box, html) {
  const el = document.createElementNS(SVG, 'svg');
  el.setAttribute('class', className);
  el.setAttribute('viewBox', `0 0 ${box.w} ${box.h}`);
  Object.assign(el.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
  el.innerHTML = html;
  return play.add(c.under, el);
}

// ── Est. 1RM: it climbs ─────────────────────────────────────────────

const breaksThrough = {
  name: 'Breaks through',
  play(play, c) {
    const y = c.n.y - 3;
    const half = c.W / 2 - 34;
    const lids = [
      [c.draw('pr-fx-lid', { left: '34px', top: `${y}px`, width: `${half}px`, transformOrigin: '100% 50%' }), -1],
      [c.draw('pr-fx-lid', { left: `${c.W / 2}px`, top: `${y}px`, width: `${half}px`, transformOrigin: '0 50%' }), 1],
    ];
    const start = c.was * 0.8;
    c.set(start);
    c.count(start, c.was, 160, 380);
    c.count(c.was, c.to, 640, 260);
    play.move(c.num, [
      { transform: 'translateY(9px) scale(.8)' },
      { transform: 'translateY(5px) scale(.86)', offset: 0.52, easing: 'linear' },
      { transform: 'translateY(5px) scale(.88,.84)', offset: 0.66, easing: SPRING },
      { transform: 'none' },
    ], { at: 160, d: 720 });
    for (const [lid, side] of lids) {
      play.move(lid, [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: 120, d: 220 });
      play.move(lid, [{ transform: 'none' }, { transform: `rotate(${side * 2.6}deg) translateY(-2px)` }], { at: 500, d: 150, ease: 'ease-in', fill: 'none' });
      leave(play, lid, 640, 150, { transform: `translateX(${side * 60}px)` });
    }
    THROW.up(play, c, 640);
    beat(play, c, 650);
  },
};

// The last bests before today's, and today's.
const climbSteps = (climb) => climb.points.slice(-6);

const yourClimb = {
  name: 'Your climb',
  fits: (c) => c.climb && c.room >= 84,
  play(play, c) {
    const steps = climbSteps(c.climb);
    const last = steps.length - 1;
    const base = c.n.b + 84;
    const low = steps[0].value;
    const span = steps[last - 1].value - low || 1;
    // Up through the empty part of the card, and today's step on the same scale: a small gain is drawn small, but
    // never so flat that it can't be seen, and a huge one stops beside the number.
    const today = Math.min(base - 50 - c.n.y - 8, Math.max(28, ((steps[last].value - steps[last - 1].value) / span) * 50));
    const x = (i) => (i === last ? c.W - 26 : 8 + ((c.W - 82) * i) / Math.max(1, last - 1));
    const y = (i) => (i === last ? base - 50 - today : base - ((steps[i].value - low) / span) * 50);
    const d = steps.map((_, i) => `${i ? 'L' : 'M'}${x(i)} ${y(i)}`).join('');
    const dots = steps.map((_, i) => `<circle class="${i === last ? 'is-new' : ''}" cx="${x(i)}" cy="${y(i)}" r="${i === last ? 6 : 3.5}"/>`).join('');
    const line = drawing(play, c, 'pr-fx-climb', { x: 0, y: 0, w: c.W, h: 400 },
      `<path d="${d}"/>${dots}<circle class="is-halo" cx="${x(last)}" cy="${y(last)}" r="6"/>`);
    const start = 180;
    const gap = 560 / last;
    play.move(line.querySelector('path'), [{ clipPath: 'inset(-20px 100% -20px -20px)' }, { clipPath: 'inset(-20px -20px -20px -20px)' }], { at: start, d: gap * last, ease: 'linear', fill: 'both' });
    line.querySelectorAll('circle:not(.is-halo)').forEach((dot, i) =>
      play.move(dot, [{ transform: 'scale(0)' }, { transform: 'none' }], { at: start + gap * i, d: 240, ease: SPRING }));
    c.show(steps[0].bare, false);
    steps.forEach((step, i) => {
      if (i === 0) return;
      play.when(start + gap * i, () => (i === last ? c.last() : c.show(step.bare, false)));
      swell(play, c.num, start + gap * i, i === last ? 1.13 : 1.03, i === last ? 300 : 100);
    });
    play.move(line.querySelector('.is-halo'), [{ transform: 'none', opacity: 0.6 }, { transform: 'scale(6)', opacity: 0 }], { at: start + gap * last, d: 520, fill: 'forwards' });
    leave(play, line, start + gap * last + 60, 420);
    THROW.tip(play, c, start + gap * last, y(last));
    beat(play, c, start + gap * last + 120);
  },
};

const stepsUp = {
  name: 'Steps up',
  fits: (c) => c.climb && c.room >= 96,
  play(play, c) {
    const steps = climbSteps(c.climb);
    const last = steps.length - 1;
    const [w, gap] = [24, 9];
    const left = c.n.cx - (steps.length * w + last * gap) / 2;
    const base = c.n.b + 96;
    const low = steps[0].value;
    const span = steps[last - 1].value - low || 1;
    const each = 500 / last;
    c.show(steps[0].bare, false);
    steps.forEach((step, i) => {
      const h = i === last ? 62 : 14 + ((step.value - low) / span) * 26;
      const at = 170 + each * i + (i === last ? 70 : 0);
      const bar = c.draw(`pr-fx-step${i === last ? ' is-new' : ''}`, { left: `${left + i * (w + gap)}px`, top: `${base - h}px`, width: `${w}px`, height: `${h}px` });
      play.move(bar, [{ transform: 'scaleY(0)' }, { transform: 'none' }], { at: at - 60, d: i === last ? 300 : 200, ease: SOFT });
      leave(play, bar, 930);
      if (i === 0) return;
      play.when(at, () => (i === last ? c.last() : c.show(step.bare, false)));
      swell(play, c.num, at, i === last ? 1.12 : 1.03, i === last ? 300 : 90);
    });
    THROW.up(play, c, 760);
    beat(play, c, 960);
  },
};

// ── Top weight: heft ────────────────────────────────────────────────

const lands = {
  name: 'Lands',
  play(play, c) {
    const hit = 470;
    const old = c.again(c.text(c.was), 'pr-fx-again pr-fx-old');
    play.move(old, [{ opacity: 0 }, { opacity: 1 }], { at: 80, d: 180 });
    old.style.transformOrigin = '50% 100%';
    // Pressed flat before the new one is there to be read: two numbers are never on top of each other.
    leave(play, old, hit - 150, 110, { transform: 'scale(1.1,.12)' });
    c.num.style.transformOrigin = '50% 100%';
    play.undo(() => { c.num.style.transformOrigin = ''; });
    play.move(c.num, [
      { opacity: 0, transform: 'translateY(-14px) scale(1.14)', easing: IN },
      { opacity: 1, offset: 0.26, transform: 'translateY(-9px) scale(1.1)', easing: IN },
      { opacity: 1, offset: 0.38, transform: 'translateY(0) scale(1)', easing: 'ease-out' },
      { offset: 0.54, transform: 'scale(1.1,.82)', easing: 'ease-out' },
      { offset: 0.78, transform: 'scale(.98,1.04)' },
      { transform: 'none' },
    ], { at: hit - 150, d: 395 });
    jolt(play, c, hit, 11);
    THROW.dust(play, c, hit + 40);
    beat(play, c, hit + 60);
  },
};

// It rises, sticks for a moment with the old best still whole enough to read, then locks out and pushes the old best off the top. Both numbers are seen through the same
// window: the clip moves against each one exactly as far as the number moves.
const PRESS = [[0, 100], [0.28, 80], [0.46, 74], [0.8, -5], [1, 0]];
const PRESS_EASE = ['cubic-bezier(.3,0,.7,1)', 'linear', 'cubic-bezier(.5,0,.3,1)', 'ease-out', 'linear'];
const through = (offset, y, i) => ({
  offset,
  transform: `translateY(${y}%)`,
  clipPath: `inset(calc(${-y}% - 4px) -40px calc(${y}% - 2px))`,
  easing: PRESS_EASE[i],
});

const pressedUp = {
  name: 'Pressed up',
  play(play, c) {
    const old = c.again(c.text(c.was), 'pr-fx-again pr-fx-old');
    play.move(c.num, PRESS.map(([offset, y], i) => through(offset, y, i)), { at: 180, d: 760 });
    play.move(old, PRESS.map(([offset, y], i) => through(offset, Math.min(0, y - 100), i)), { at: 180, d: 760, fill: 'both' });
    play.move(c.card, [0, 1, -1, 1.4, -1.4, 1, 0].map((x) => ({ transform: `translateX(${x}px)` })), { at: 380, d: 170, ease: 'linear', fill: 'none' });
    THROW.up(play, c, 760);
    beat(play, c, 780);
  },
};

const loadedUp = {
  name: 'Loaded up',
  play(play, c) {
    const y = c.n.y + c.n.h / 2;
    const bar = c.draw('pr-fx-bar', { top: `${y - 2}px` });
    play.move(bar, [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: 100, d: 240 });
    const inner = boxIn(c.digits, c.front).w / 2 + 34;
    c.set(c.was);
    [[340, 58], [540, 44]].forEach(([at, h], i) => {
      for (const side of [-1, 1]) {
        const plate = c.draw('pr-fx-plate', { left: `${c.n.cx + side * (inner + i * 13) - 5}px`, top: `${y - h / 2}px`, height: `${h}px` });
        play.move(plate, [{ transform: `translateX(${side * 130}px)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], { at: at - 190, d: 190, ease: 'cubic-bezier(.4,0,.8,.6)', fill: 'both' });
        leave(play, plate, 800, 180, { transform: `translateX(${side * 24}px)` });
      }
      // The second pair is the one that takes you past your best.
      if (i === 1) play.when(at, c.last);
      swell(play, c.num, at, 1.05 + i * 0.03, 190);
      play.move(bar, [{ transform: 'none' }, { transform: 'translateY(3px)', offset: 0.3 }, { transform: 'none' }], { at, d: 180, fill: 'none' });
    });
    leave(play, bar, 800, 180);
    THROW.sides(play, c, 560);
    beat(play, c, 600);
  },
};

// ── Volume: it adds up ──────────────────────────────────────────────

// The running total after each set. Many sets share the first layer, so there are never more than `most`.
export function layersOf(totals, most) {
  return totals.length <= most ? totals : totals.slice(totals.length - most);
}

const stacksUp = {
  name: 'Stacks up',
  fits: (c) => c.totals?.length > 1 && c.room >= 60,
  play(play, c) {
    const layers = layersOf(c.totals, 5);
    const last = layers.length - 1;
    const w = 150;
    c.set(0);
    layers.forEach((total, i) => {
      const at = 220 + (360 / last) * i;
      const slab = c.draw(`pr-fx-slab${i === last ? ' is-new' : i % 2 ? ' is-light' : ''}`, { left: `${c.n.cx - w / 2}px`, top: `${c.n.b + 62 - i * 11}px`, width: `${w}px` });
      play.move(slab, [{ transform: 'translateY(-16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { at: at - 130, d: 140, ease: IN, fill: 'both' });
      leave(play, slab, 730, 150, { transform: 'scaleX(1.12)' });
      c.count(i ? layers[i - 1] : 0, total, at, Math.min(150, 340 / last));
      swell(play, c.num, at, i === last ? 1.11 : 1.05, 190);
    });
    THROW.up(play, c, 640);
    beat(play, c, 780);
  },
};

const FLY_IN = [[-112, 74], [112, 74], [0, 88], [-112, 20], [112, 20]];
const addsUp = {
  name: 'Adds up',
  fits: (c) => c.totals?.length > 1,
  play(play, c) {
    const layers = layersOf(c.totals, 5);
    const last = layers.length - 1;
    c.set(0);
    layers.forEach((total, i) => {
      const before = i ? layers[i - 1] : 0;
      const at = 360 + (320 / last) * i;
      const [x, y] = FLY_IN[(FLY_IN.length + i - layers.length + 3) % FLY_IN.length];
      const chip = play.add(c.over, node('pr-fx-chip', { left: `${c.n.cx}px`, top: `${c.n.cy}px` }, { text: `+${c.text(total - before)}` }));
      play.move(chip, [
        { transform: `translate(-50%,-50%) translate(${x}px,${y}px) scale(.8)`, opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${x * 0.8}px,${y * 0.86}px)`, opacity: 1, offset: 0.45, easing: IN },
        { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
      ], { at: at - 280, d: 300, fill: 'both' });
      c.count(before, total, at, Math.min(120, 300 / last));
      swell(play, c.num, at, i === last ? 1.12 : 1.06, 190);
    });
    THROW.up(play, c, 690);
    beat(play, c, 700);
  },
};

// ── Most reps: one by one ───────────────────────────────────────────

// When each rep is counted: the ones you have done before run by, and the new ones (the last four of many) land slowly.
export function repTimes(was, to) {
  const slow = Math.min(4, Math.max(1, Math.round(to - was)));
  const quick = to - slow;
  return Array.from({ length: to }, (_, i) => (i < quick ? 180 + (336 * i) / quick : 516 + 150 * (i - quick)));
}

const oneByOne = {
  name: 'One by one',
  play(play, c) {
    const times = repTimes(c.was, c.to);
    const end = times[times.length - 1];
    c.set(Math.min(2, c.to));
    times.forEach((at, i) => {
      play.when(at, () => c.set(Math.max(i + 1, Math.min(2, c.to))));
      const fresh = i + 5 - c.to;
      if (at < 516 || fresh < 1) return;
      play.move(c.num, [{ transform: 'none' }, { transform: `translateY(${-6 - fresh * 3}px) scale(${1.05 + fresh * 0.05})`, offset: 0.4 }, { transform: 'none' }], { at: at - 20, d: 210, ease: 'ease-out', fill: 'none' });
      if (at < end) THROW.up(play, c, at, 10);
    });
    THROW.up(play, c, end, 44);
    beat(play, c, end);
  },
};

const tally = {
  name: 'Tally',
  // Past forty the marks would touch.
  fits: (c) => c.to <= 40,
  play(play, c) {
    const times = repTimes(c.was, c.to);
    const end = times[times.length - 1];
    const radius = c.p.w / 2 + 12;
    c.set(Math.min(2, c.to));
    times.forEach((at, i) => {
      const turn = ((i + 0.5) / c.to) * Math.PI * 2 - Math.PI / 2;
      const fresh = i + 1 > c.was;
      const mark = c.draw(`pr-fx-tick${fresh ? ' is-new' : ''}`, {
        left: `${c.p.cx + Math.cos(turn) * radius}px`, top: `${c.p.cy + Math.sin(turn) * radius}px`, rotate: `${(turn * 180) / Math.PI + 90}deg`,
      });
      play.when(at, () => c.set(Math.max(i + 1, Math.min(2, c.to))));
      play.move(mark, [{ transform: 'scale(0)' }, { transform: 'none' }], { at, d: fresh ? 260 : 140, ease: SPRING });
      leave(play, mark, end + 280 + (200 * i) / c.to, 260, { transform: 'scale(1.3)' });
      if (at >= 516) swell(play, c.num, at, 1.1, 190);
    });
    THROW.up(play, c, end);
    beat(play, c, end);
  },
};

// ── Longest time: a ring fills ──────────────────────────────────────

function ring(play, c) {
  const radius = c.p.w / 2 + 9;
  const size = radius * 2 + 24;
  const length = 2 * Math.PI * radius;
  const circle = (name) => `<circle class="${name}" cx="${size / 2}" cy="${size / 2}" r="${radius}"/>`;
  const el = drawing(play, c, 'pr-fx-ring', { x: c.p.cx - size / 2, y: c.p.cy - size / 2, w: size, h: size },
    `<g transform="rotate(-90 ${size / 2} ${size / 2})">${circle('is-track')}${circle('is-old')}${circle('is-new')}</g>`);
  const [old, fresh] = [el.querySelector('.is-old'), el.querySelector('.is-new')];
  old.style.strokeDasharray = length;
  old.style.strokeDashoffset = length;
  fresh.style.opacity = 0;
  play.move(el, [{ opacity: 0 }, { opacity: 1 }], { at: 60, d: 160 });
  return { el, old, fresh, length };
}

const fillsTheRing = {
  name: 'Fills the ring',
  play(play, c) {
    const { el, old, fresh, length } = ring(play, c);
    const mark = c.was / c.to;
    c.set(0);
    // Up to the old best at one pace, then the rest slows into the new one.
    const ease = (x) => (x < 0.55 ? easeInOut(x / 1.1) * 2 * mark : mark + (1 - mark) * easeOut((x - 0.55) / 0.45));
    play.tween(160, 720, (q) => {
      c.set(q * c.to);
      old.style.strokeDashoffset = length * (1 - Math.min(q, mark));
      if (q <= mark) return;
      old.classList.add('is-past');
      fresh.style.opacity = 1;
      fresh.style.strokeDasharray = `0 ${length * mark} ${length * (q - mark)} ${length}`;
    }, ease);
    leave(play, el, 900, 420, { transform: 'scale(1.16)' });
    swell(play, c.num, 860, 1.08, 280);
    THROW.up(play, c, 850);
    beat(play, c, 860);
  },
};

const secondLap = {
  name: 'Second lap',
  play(play, c) {
    const { el, old, fresh, length } = ring(play, c);
    // A little longer than life, so a second or two can still be seen.
    const more = Math.min(1, ((c.to - c.was) / c.was) * 1.6);
    fresh.style.strokeDasharray = length;
    c.set(0);
    play.tween(160, 440, (q) => {
      c.set(c.was * q);
      old.style.strokeDashoffset = length * (1 - q);
    }, easeInOut);
    play.tween(640, 260, (q) => {
      c.set(q === 1 ? c.to : c.was + (c.to - c.was) * q);
      fresh.style.opacity = 1;
      fresh.style.strokeDashoffset = length * (1 - more * q);
    }, easeOut);
    play.move(el, [{ transform: 'none' }, { transform: 'scale(1.03)', offset: 0.4 }, { transform: 'none' }], { at: 590, d: 200, fill: 'none' });
    leave(play, el, 960, 380, { transform: 'scale(1.16)' });
    swell(play, c.num, 880, 1.08, 280);
    THROW.up(play, c, 870);
    beat(play, c, 880);
  },
};

// ── Least help: something lets go ───────────────────────────────────

const letsGo = {
  name: 'Lets go',
  play(play, c) {
    const pad = c.draw('pr-fx-pad', { left: `${c.p.cx - 46}px`, top: `${c.p.b - 4}px` });
    play.move(pad, [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { at: 100, d: 220 });
    play.move(c.pic, [{ transform: 'none' }, { transform: 'translateY(5px)', offset: 0.22 }, { transform: 'translateY(-9px)', offset: 0.6, easing: 'ease-in-out' }, { transform: 'none' }], { at: 380, d: 640, ease: 'ease-out', fill: 'none' });
    play.move(pad, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(6px)', opacity: 1, offset: 0.2 }, { transform: 'translateY(24px) rotate(5deg)', opacity: 0 }], { at: 400, d: 240, ease: IN, fill: 'forwards' });
    c.set(c.was);
    c.count(c.was, c.to, 440, 320);
    THROW.up(play, c, 690);
    beat(play, c, 700);
  },
};

const takesOneOff = {
  name: 'Takes one off',
  fits: (c) => c.room >= 50,
  play(play, c) {
    const [w, gap] = [34, 5];
    const left = c.n.cx - (4 * w + 3 * gap) / 2;
    c.set(c.was);
    for (let i = 0; i < 4; i++) {
      const block = c.draw('pr-fx-block', { left: `${left + i * (w + gap)}px`, top: `${c.n.b + 40}px`, width: `${w}px` });
      play.move(block, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { at: 110 + i * 40, d: 200, ease: SOFT });
      if (i < 3) leave(play, block, 640, 160);
      else play.move(block, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(14px)', opacity: 1, offset: 0.35 }, { transform: 'translateX(96px)', opacity: 0 }], { at: 420, d: 340, ease: 'ease-in', fill: 'forwards' });
    }
    c.count(c.was, c.to, 480, 220);
    play.move(c.num, [{ transform: 'none' }, { transform: 'translateY(-10px)', offset: 0.45 }, { transform: 'none' }], { at: 480, d: 460, ease: 'ease-out', fill: 'none' });
    THROW.up(play, c, 650);
    beat(play, c, 660);
  },
};

// ── Distance: it covers ground ──────────────────────────────────────

const pastTheFlag = {
  name: 'Past the flag',
  fits: (c) => c.room >= 54,
  play(play, c) {
    const y = c.n.b + Math.min(63, c.room - 12);
    const d = `M-10 ${y + 4}C40 ${y - 14} 70 ${y - 18} 112 ${y - 5}S176 ${y + 12} 226 ${y + 4}S282 ${y - 16} ${c.W + 14} ${y - 12}`;
    const route = drawing(play, c, 'pr-fx-route', { x: 0, y: 0, w: c.W, h: 400 },
      `<path class="is-track" d="${d}"/><path class="is-done" d="${d}" pathLength="1"/><g class="is-flag"><path d="M0 0V-21"/><path d="M0 -21L12 -16.5L0 -12Z"/></g><circle r="7"/>`);
    const done = route.querySelector('.is-done');
    const me = route.querySelector('circle');
    const flag = route.querySelector('.is-flag');
    const total = done.getTotalLength();
    const spot = done.getPointAtLength(total * 0.8);
    flag.setAttribute('transform', `translate(${spot.x} ${spot.y})`);
    done.style.strokeDashoffset = 1;
    me.setAttribute('cx', -20);
    c.set(0);
    play.tween(140, 760, (q) => {
      const at = done.getPointAtLength(total * Math.min(q, 0.985));
      done.style.strokeDashoffset = 1 - q;
      me.setAttribute('cx', at.x);
      me.setAttribute('cy', at.y);
      c.set(q === 1 ? c.to : q < 0.8 ? (c.was * q) / 0.8 : c.was + ((c.to - c.was) * (q - 0.8)) / 0.2);
      if (q > 0.81) route.classList.add('is-past');
    }, easeInOut);
    for (const part of flag.children) leave(play, part, 620, 260, { transform: 'rotate(70deg)' });
    leave(play, route, 900, 260);
    swell(play, c.num, 880, 1.08, 280);
    THROW.along(play, c, 850);
    beat(play, c, 920);
  },
};

const theRoadGoesBy = {
  name: 'The road goes by',
  fits: (c) => c.room >= 54,
  play(play, c) {
    const road = c.draw('pr-fx-road', { top: `${c.n.b + 38}px` });
    const lane = node('');
    road.append(lane);
    play.move(road, [{ opacity: 0 }, { opacity: 1 }], { at: 60, d: 140 });
    play.move(lane, [{ transform: 'none' }, { transform: 'translateX(-1200px)' }], { at: 100, d: 900, ease: 'cubic-bezier(.3,.1,.25,1)', fill: 'both' });
    play.move(c.pic, Array.from({ length: 13 }, (_, i) => ({ transform: `translateY(${i % 2 ? -5 * (1 - i / 13) : 0}px)` })), { at: 120, d: 760, ease: 'cubic-bezier(.3,.3,.6,1)', fill: 'none' });
    c.set(0);
    c.count(0, c.to, 120, 800);
    leave(play, road, 840, 220);
    swell(play, c.num, 820, 1.08, 280);
    THROW.along(play, c, 800);
    beat(play, c, 860);
  },
};

// ── Pace: it goes past ──────────────────────────────────────────────

const speedsIn = {
  name: 'Speeds in',
  play(play, c) {
    const old = c.again(c.text(c.was), 'pr-fx-again pr-fx-old');
    play.move(old, [{ opacity: 0 }, { opacity: 1 }], { at: 60, d: 160 });
    leave(play, old, 400, 220, { transform: 'translateX(150px) skewX(-18deg)' });
    const brake = 'cubic-bezier(.1,.6,.3,1)';
    play.move(c.num, [
      { transform: 'translateX(-330px) skewX(-22deg)', opacity: 0, easing: brake },
      { transform: 'translateX(-280px) skewX(-22deg)', opacity: 1, offset: 0.12, easing: brake },
      { transform: 'translateX(16px) skewX(-13deg)', offset: 0.55, easing: 'ease-out' },
      { transform: 'translateX(-5px) skewX(6deg)', offset: 0.78, easing: 'ease-out' },
      { transform: 'none', opacity: 1 },
    ], { at: 330, d: 480 });
    [0.2, 0.42, 0.62, 0.82].forEach((k, i) => {
      const streak = c.draw('pr-fx-streak', { top: `${c.n.y + c.n.h * k}px`, width: `${90 + ((i * 53) % 80)}px` });
      play.move(streak, [{ transform: 'translateX(-200px)', opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { transform: `translateX(${c.W + 40}px)`, opacity: 0 }], { at: 330 + i * 38, d: 380, ease: 'cubic-bezier(.2,.4,.5,1)', fill: 'both' });
    });
    THROW.along(play, c, 540);
    beat(play, c, 580);
  },
};

const overtakes = {
  name: 'Overtakes',
  fits: (c) => c.room >= 56,
  play(play, c) {
    const left = 30;
    const w = c.W - 2 * left;
    const top = c.n.b + 46;
    const start = c.was * (c.lowerIsBetter ? 1.06 : 0.94);
    const track = c.draw('pr-fx-track', { left: `${left}px`, top: `${top}px`, width: `${w}px` });
    const old = c.draw('pr-fx-racer is-old', { left: `${left}px`, top: `${top + 2}px` });
    const me = c.draw('pr-fx-racer', { left: `${left}px`, top: `${top + 2}px` });
    play.move(track, [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: 60, d: 200 });
    for (const racer of [old, me]) play.move(racer, [{ opacity: 0 }, { opacity: 1 }], { at: 80, d: 120 });
    c.set(start);
    play.tween(200, 640, (q) => {
      const v = q === 1 ? c.to : start + (c.to - start) * q;
      me.style.transform = `translateX(${w * q}px)`;
      me.classList.toggle('is-past', c.past(v));
      c.set(v);
    }, (x) => x * x * (1.9 - 0.9 * x));
    play.tween(200, 640, (q) => { old.style.transform = `translateX(${w * (0.1 + 0.76 * q)}px)`; });
    for (const part of [track, old, me]) play.move(part, [{ opacity: 1 }, { opacity: 0 }], { at: 880, d: 200, fill: 'forwards' });
    swell(play, c.num, 830, 1.08, 280);
    THROW.along(play, c, 830);
    beat(play, c, 900);
  },
};

// ── The big one: a best that stood for months ───────────────────────

// Kept off the title under the drawing.
const CIRCLES = [['orange', 74, -96, -70], ['amber', 58, 104, -58], ['cream', 42, 96, 26], ['rust', 46, -94, 30]];

// Huddle's four circles gather around the drawing, then burst.
const gathersAndBursts = {
  name: 'Gathers and bursts',
  play(play, c) {
    play.move(c.pic, [{ transform: 'scale(.86)' }, { transform: 'scale(.8)', offset: 0.75 }, { transform: 'none' }], { at: 100, d: 1000, ease: 'ease-in-out' });
    CIRCLES.forEach(([hue, r, x, y], i) => {
      const dot = c.draw(`pr-fx-dot confetti-piece--${hue}`, { left: `${c.p.cx - r}px`, top: `${c.p.cy - r}px`, width: `${r * 2}px`, height: `${r * 2}px` });
      const close = `translate(${x * 0.16}px,${y * 0.16}px) scale(.92)`;
      play.move(dot, [
        { transform: `translate(${x * 2.6}px,${y < 0 ? y * 2.2 : y}px) scale(.5)`, opacity: 0 },
        { opacity: 0.75, offset: 0.2 },
        { transform: `translate(${x * 0.5}px,${y * 0.5}px)`, opacity: 0.75, offset: 0.72, easing: 'ease-in' },
        { transform: close, opacity: 0.75 },
      ], { at: 60 + i * 50, d: 840 - i * 50, fill: 'both' });
      play.move(dot, [{ transform: close, opacity: 0.6 }, { transform: `translate(${x * 1.5}px,${y * 1.5}px) scale(1.7)`, opacity: 0 }], { at: 960, d: 340, fill: 'forwards' });
    });
    const start = c.was * (c.lowerIsBetter ? 1.2 : 0.8);
    c.set(start);
    c.count(start, c.was, 200, 620, easeInOut);
    c.count(c.was, c.to, 960, 340);
    play.move(c.num, [{ transform: 'scale(.8)' }, { transform: 'scale(.86)', offset: 0.62, easing: SPRING }, { transform: 'scale(1.14)', offset: 0.8 }, { transform: 'none' }], { at: 160, d: 1290 });
    jolt(play, c, 960, 8);
    THROW.up(play, c, 950, 60);
    THROW.sides(play, c, 1080, 50);
    beat(play, c, 980);
  },
};

// For a record there is nothing to compare with, and a phone on its side: the number itself, and the burst.
const countsUp = {
  name: 'Counts up',
  play(play, c) {
    if (c.was != null && c.was !== c.to) {
      c.set(c.was);
      c.count(c.was, c.to, 240, 420);
    }
    play.move(c.num, [{ transform: 'scale(.9)' }, { transform: 'scale(1.1)', offset: 0.7 }, { transform: 'none' }], { at: 200, d: 620 });
    THROW.up(play, c, 620);
    beat(play, c, 640);
  },
};

// ── Which one ───────────────────────────────────────────────────────

export const PR_MOTIONS = {
  est1rm: [breaksThrough, yourClimb, stepsUp],
  heaviest: [lands, pressedUp, loadedUp],
  sessionVolume: [stacksUp, addsUp],
  reps: [oneByOne, tally],
  seconds: [fillsTheRing, secondLap],
  help: [letsGo, takesOneOff],
  distance: [pastTheFlag, theRoadGoesBy],
  pace: [speedsIn, overtakes],
  speed: [speedsIn, overtakes],
};

// A volume and a weight go by the record; the rest by what kind of number it is.
export function motionsFor(type, kind) {
  if (type === 'sessionVolume') return PR_MOTIONS.sessionVolume;
  if (kind === 'weight') return PR_MOTIONS[type === 'heaviest' ? 'heaviest' : 'est1rm'];
  return PR_MOTIONS[kind] ?? [];
}

// The last one shown of each kind, so the same one never comes twice in a row.
const shownLast = new Map();

export function pickMotion(type, { arrival, ...card }) {
  const { kind, was, to, days } = arrival;
  if (was == null || was === to || !card.upright) return countsUp;
  if (days >= STOOD_DAYS) return gathersAndBursts;
  const all = motionsFor(type, kind);
  const fitting = all.filter((m) => m.fits?.({ ...card, was, to }) ?? true);
  const fresh = fitting.filter((m) => m.name !== shownLast.get(all));
  const from = fresh.length > 0 ? fresh : fitting;
  const picked = from[Math.floor(Math.random() * from.length)] ?? countsUp;
  shownLast.set(all, picked.name);
  return picked;
}

// Turning to "Your climb" ends the moment there and then: what is in the air fades, and nothing new is thrown over it.
function endsOnTurn(play, c) {
  const pages = c.front.closest('.pr-card-pages');
  const turned = () => {
    if (pages.scrollLeft < 4) return;
    const last = c.sky.cloneNode();
    for (const piece of c.sky.children) {
      const { transform, opacity } = getComputedStyle(piece);
      const copy = piece.cloneNode();
      Object.assign(copy.style, { transform, opacity });
      last.append(copy);
    }
    c.sky.after(last);
    play.stop();
    const gone = animate(last, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
    if (gone) gone.onfinish = () => last.remove();
    else last.remove();
  };
  pages.addEventListener('scroll', turned);
  play.undo(() => pages.removeEventListener('scroll', turned));
}

// Draws one onto the card in `scrim`. NewPrCard and PRCelebration give it the empty layers it draws in.
export function composePr(play, scrim, { type, arrival, climb }) {
  const c = measure(play, scrim, { arrival, climb });
  const motion = pickMotion(type, { ...c, arrival });
  scrim.dataset.motion = motion.name;
  endsOnTurn(play, c);
  motion.play(play, c);
}
