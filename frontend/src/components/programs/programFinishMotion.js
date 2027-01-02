import { IN, OUT, SPRING, boxIn, countIn, easeOut, node, swell } from '../../lib/motion';

// Finishing a whole program (ProgramFinish.jsx): one of two ways in, then the page fills in. Nate picked both from
// playable samples (2027-01-01). Rules and reasons: docs/architecture/motion.md.

export const PROGRAM_PACE = 1.25;

// The barbell only for a program that had one in it, and then either, at random.
export function wayIn({ barbell }, random = Math.random) {
  return barbell && random() < 0.5 ? barbellUp : weeksLand;
}

// The page itself: the check, the numbers, and each lift climbing from where it began.
export function fillIn(play, page, at = 0) {
  const one = (selector) => page.querySelector(selector);
  play.from(one('.finish-buttons'), { opacity: 0 }, { at: 120, d: 200 });
  play.from(one('.finish-mark'), { transform: 'scale(0)' }, { at: at + 80, d: 460, ease: SPRING });
  play.from(one('.finish-title'), { opacity: 0, transform: 'translateY(14px)' }, { at, d: 380 });
  page.querySelectorAll('.brand-card__stat').forEach((stat, i) => {
    const t = at + 200 + i * 110;
    play.from(stat, { opacity: 0, transform: 'translateY(12px)' }, { at: t, d: 320 });
    countIn(play, stat.querySelector('.brand-card__value[data-counts]'), { at: t, d: 560 });
  });
  play.from(one('.program-finished-label'), { opacity: 0 }, { at: at + 560, d: 300 });
  const lifts = page.querySelectorAll('.program-finished-lifts li');
  lifts.forEach((lift, i) => {
    const t = at + 700 + i * 330;
    const to = lift.querySelector('[data-from]');
    const from = Number(to.dataset.from) || 0;
    play.from(lift, { opacity: 0, transform: 'translateY(10px)' }, { at: t - 90, d: 280 });
    countIn(play, to, { at: t + 120, d: 560, from, ease: easeOut });
    const line = play.add(lift, node('program-fx-line'));
    const began = Math.min(0.8, from / Math.max(1, parseFloat(to.dataset.to))) * 0.7;
    play.move(line, [{ transform: `scaleX(${began})`, opacity: 0 }, { opacity: 1, offset: 0.12 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.7 }, { transform: 'scaleX(1)', opacity: 0 }], { at: t + 40, d: 900, ease: 'cubic-bezier(.3,0,.1,1)', fill: 'both' });
    swell(play, to, t + 640, 1.16, 300);
  });
  const more = one('.finish-more');
  if (!more) return;
  play.from(more, { opacity: 0, transform: 'translateY(14px)' }, { at: at + (lifts.length ? 800 + lifts.length * 330 : 620), d: 380 });
  // Not there to be touched before it can be seen: a tap that ends the moment must not also choose one of them.
  more.style.pointerEvents = 'none';
  play.undo(() => more.style.removeProperty('pointer-events'));
}

// A layer of its own over the page, for what the moment brings along. Cut off at the page, and read by nobody.
function layerOn(play, page) {
  const layer = play.add(page, node('program-fx'));
  layer.setAttribute('aria-hidden', 'true');
  return layer;
}

const weekWords = ({ from, to }) => (from === to ? `Week ${from}` : `Weeks ${from} ${to === from + 1 ? 'and' : 'to'} ${to}`);

const TICK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l5 5L19 7"/></svg>';

// Every week lands on the one before, ticked off, and the pile opens into the card.
export function weeksLand(play, page, { piles }) {
  const layer = layerOn(play, page);
  const card = page.querySelector('.brand-card');
  const c = boxIn(card, page);
  const [w, h, gap] = [Math.min(290, c.w - 40), 62, 8];
  // The pile stands at the card's foot, or as low as the screen shows.
  const floor = Math.min(c.b - 24, page.offsetHeight - 110);
  const FALL = 300;
  const landsAt = (i) => 60 + i * 340 - i * i * 7;
  const boxes = piles.map((pile, i) => {
    const y = floor - h * (i + 1) - gap * i;
    const held = node('program-fx-held');
    const box = node('program-fx-week', { left: `${c.cx - w / 2}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const words = node('program-fx-words');
    words.textContent = weekWords(pile);
    // As many drawings as stand beside the words: "Weeks 10 to 12" on a small phone leaves room for two.
    const fits = Math.floor((w - 62 - words.textContent.length * 8.6) / 48);
    box.append(words);
    for (const src of pile.pictures.slice(0, Math.max(0, fits))) {
      const picture = document.createElement('img');
      picture.alt = '';
      picture.src = src;
      picture.onerror = () => picture.remove();
      box.append(picture);
    }
    const tick = node('program-fx-tick');
    tick.innerHTML = TICK;
    box.append(tick);
    held.append(box);
    layer.append(held);
    const t = landsAt(i);
    play.move(box, [{ transform: `translateY(${-y - h - 40}px) rotate(${i % 2 ? 5 : -5}deg)` }, { transform: 'none' }], { at: t, d: FALL, ease: IN, fill: 'both' });
    play.move(tick, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { at: t + FALL + 40, d: 260, ease: SPRING, fill: 'both' });
    return { box, held, y };
  });
  // Each landing is felt by the ones under it.
  piles.forEach((_, i) => {
    boxes.slice(0, i + 1).forEach(({ held }, k) => {
      play.move(held, [{ transform: 'none' }, { transform: `translateY(${7 - k * 0.5}px)`, offset: 0.3 }, { transform: 'none' }], { at: landsAt(i) + FALL, d: 240, ease: 'ease-out', fill: 'none' });
    });
  });
  const open = landsAt(piles.length - 1) + FALL + 420;
  boxes.forEach(({ box, y }) => {
    const middle = `translateY(${c.cy - y - h / 2}px)`;
    play.move(box, [{ transform: 'none', opacity: 1 }, { transform: `${middle} scale(1.02)`, opacity: 1, offset: 0.7 }, { transform: `${middle} scale(1.04)`, opacity: 0 }], { at: open, d: 330, ease: 'cubic-bezier(.5,0,.7,.5)', fill: 'forwards' });
  });
  play.move(card, [
    { clipPath: `inset(${Math.max(0, c.h / 2 - h / 2)}px ${(c.w - w) / 2}px round 18px)`, opacity: 0 },
    { opacity: 1, offset: 0.12 },
    { clipPath: 'inset(0px 0px round 24px)', opacity: 1 },
  ], { at: open + 210, d: 520, ease: OUT });
  // Not while the card's edge is still passing over it.
  play.from(card.querySelector('.brand-card__top'), { opacity: 0 }, { at: open + 480, d: 260 });
  fillIn(play, page, open + 330);
}

// The app's own colors, from the biggest plate to the smallest.
const PLATES = [['#a8482a', 138], ['#d4653c', 124], ['#eba04f', 106], ['#5c7f6b', 88]];

// A plate a side for every week, then the whole bar goes overhead and the card comes up with it.
export function barbellUp(play, page, { piles }) {
  const layer = layerOn(play, page);
  const card = page.querySelector('.brand-card');
  const c = boxIn(card, page);
  const middle = c.y + 40;
  const bar = node('program-fx-bar', { top: `${middle - 75}px` });
  const loaded = node('program-fx-held');
  loaded.append(node('program-fx-rod'), node('program-fx-stop', { left: '92px' }), node('program-fx-stop', { right: '92px' }));
  bar.append(loaded);
  const say = node('program-fx-say', { top: `${middle - 150}px` });
  layer.append(bar, say);
  play.move(bar, [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { d: 260, fill: 'both' });
  const SLIDE = 250;
  const onAt = (i) => 240 + i * 340 - i * i * 10;
  piles.forEach(({ to }, i) => {
    const [color, tall] = PLATES[i];
    const t = onAt(i);
    for (const side of [-1, 1]) {
      const plate = node('program-fx-plate', { top: `${75 - tall / 2}px`, height: `${tall}px`, background: color, [side < 0 ? 'left' : 'right']: `${74 - i * 19}px` });
      loaded.append(plate);
      play.move(plate, [{ transform: `translateX(${side * 130}px)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }], { at: t, d: SLIDE, ease: 'cubic-bezier(.5,0,.8,.6)', fill: 'both' });
    }
    play.move(loaded, [{ transform: 'none' }, { transform: `translateY(${5 + i}px)`, offset: 0.3 }, { transform: 'translateY(-1px)', offset: 0.7 }, { transform: 'none' }], { at: t + SLIDE, d: 230, ease: 'ease-out', fill: 'none' });
    play.when(t + SLIDE - 20, () => {
      say.textContent = `Week ${to}`;
    });
    play.move(say, [{ transform: 'scale(1.14)' }, { transform: 'none' }], { at: t + SLIDE - 10, d: 220, fill: 'none' });
  });
  // Down a little to push off, then up and away.
  const down = onAt(piles.length - 1) + SLIDE + 330;
  const up = down + 260;
  play.move(say, [{ opacity: 1 }, { opacity: 0 }], { at: down - 60, d: 160, fill: 'forwards' });
  play.move(bar, [{ transform: 'none' }, { transform: 'translateY(34px)' }], { at: down, d: 260, ease: 'cubic-bezier(.4,0,.4,1)', fill: 'forwards' });
  play.move(bar, [{ transform: 'translateY(34px)' }, { transform: `translateY(${-middle - 120}px)` }], { at: up, d: 620, ease: 'cubic-bezier(.35,0,.25,1)', fill: 'forwards' });
  play.move(card, [{ transform: `translateY(${page.offsetHeight - c.y}px)`, opacity: 0 }, { opacity: 0, offset: 0.12 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }], { at: up + 60, d: 680, ease: 'cubic-bezier(.3,.1,.15,1)' });
  fillIn(play, page, up + 420);
}
