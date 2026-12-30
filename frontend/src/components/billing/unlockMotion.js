import { OUT, SOFT, node, playMotion, settle, still } from '../../lib/motion';

// "Unlocks" (PlusCelebration.jsx), picked by Nate from ten sketches on 2026-12-30. Six padlocks snap open, the
// first ones with time to look and the rest in a run, and a warm light comes on in each tile; the plan's name in the logo stays gray until the last one is open.
// No confetti: Nate asked for something else. Rules and reasons: docs/architecture/motion.md.

const CALM = 'cubic-bezier(.22,.7,.2,1)';
const OPENS = [950, 1280, 1550, 1740, 1890, 2020];

const PADLOCK =
  '<svg class="unlocks-lock" viewBox="0 0 24 26" width="34" height="37" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M7.6 18V8a4.4 4.4 0 0 1 8.8 0v4.5"/><rect x="4" y="12" width="16" height="11.5" rx="3.2" fill="currentColor" stroke="none"/></svg>';

function unlock(play, tile, at) {
  const lit = tile.querySelector('.unlocks-lit');
  // The padlock stands where the picture will. The words are there all along: the light comes on behind them.
  const shut = node('unlocks-shut');
  shut.innerHTML = PADLOCK;
  const glow = node('unlocks-glow');
  tile.prepend(glow);
  tile.querySelector('.unlocks-pic').append(shut);
  play.undo(() => { shut.remove(); glow.remove(); });
  const lock = shut.querySelector('.unlocks-lock');

  // Pressed, it snaps open and stays open long enough to be seen. Then it is gone, and the light comes on from it.
  play.move(lock, [{ transform: 'none' }, { transform: 'translateY(2px)', offset: 0.45 }, { transform: 'none' }], { at: at - 70, d: 170, fill: 'none' });
  play.move(lock.querySelector('path'), [{ transform: 'none' }, { transform: 'translateY(-3.6px)' }], { at, d: 110, ease: 'cubic-bezier(.3,1.9,.5,1)', fill: 'both' });
  const on = at + 230;
  play.move(lock, [{ opacity: 1 }, { opacity: 0 }], { at: on, d: 90, ease: 'linear', fill: 'both' });
  play.move(lit, [{ clipPath: 'circle(0px at 50% 36%)', opacity: 0 }, { opacity: 1, offset: 0.4 }, { clipPath: 'circle(230px at 50% 36%)', opacity: 1 }], { at: on + 40, d: 360, ease: 'cubic-bezier(.3,.3,.3,1)' });
  play.move(tile.querySelector('.unlocks-label'), [{ color: 'var(--unlocks-shut)' }, { color: 'var(--brand-card-ink)' }], { at: on + 60, d: 220, ease: 'ease-out' });
  play.move(tile.querySelector('.unlocks-open'), [{ opacity: 0 }, { opacity: 1 }], { at: on + 90, d: 200, ease: 'ease-out' });
  play.move(tile, [{ transform: 'none' }, { transform: 'scale(1.035)', offset: 0.36 }, { transform: 'none' }], { at: on + 40, d: 400, fill: 'none' });
  play.move(glow, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { at: on + 40, d: 900, fill: 'both' });

  // And its picture comes alive: the line reaches back, the people step apart, the rest drops into place.
  const go = on + 90;
  play.move(tile.querySelector('.unlocks-past'), [{ clipPath: 'inset(-6px -6px -6px 100%)' }, { clipPath: 'inset(-6px -6px -6px -6px)' }], { at: go + 60, d: 420, ease: OUT });
  tile.querySelectorAll('.unlocks-drop').forEach((el) => play.move(el, [{ transform: 'translateY(-16px)' }, { transform: 'none' }], { at: go, d: 440, ease: SOFT }));
  tile.querySelectorAll('.unlocks-pop').forEach((el, i) => {
    play.move(el, [{ opacity: 0 }, { opacity: 1 }], { at: go + 210 + i * 80, d: 120, ease: 'ease-out' });
    play.move(el, [{ transform: 'scale(.8)' }, { transform: 'none' }], { at: go + 210 + i * 80, d: 340, ease: SOFT });
  });
  const who = [...tile.querySelectorAll('.unlocks-who > *')];
  who.forEach((el, i) => play.from(el, { opacity: 0, transform: `translateX(${((who.length - 1) / 2 - i) * 34}px)` }, { at: go, d: 520, ease: SOFT }));
}

export function unlocksIn(play, screen) {
  const part = (name) => screen.querySelector(`.unlocks-${name}`);
  const tiles = [...screen.querySelectorAll('.unlocks-tile')];
  const last = OPENS[tiles.length - 1];

  play.move(screen, [{ opacity: 0 }, { opacity: 1 }], { d: 300, ease: 'ease-in-out' });
  play.from(part('brand'), { opacity: 0, transform: 'translateY(12px)' }, { at: 160, d: 560, ease: CALM });
  play.move(part('room'), [{ opacity: 0.25, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { at: OPENS[0], d: last - OPENS[0] + 1200, ease: 'ease-in-out' });
  tiles.forEach((tile, i) => {
    play.from(tile, { opacity: 0, transform: 'translateY(18px)' }, { at: 240 + i * 45, d: 560, ease: CALM });
    unlock(play, tile, OPENS[i]);
  });

  // The last lock is open: the plan lights up in the name, and then it is said.
  const lit = last + 450;
  const plan = part('plan');
  play.move(plan, [{ color: 'var(--unlocks-off)' }, { color: 'var(--brand-card-highlight)' }], { at: lit, d: 260, ease: 'ease-out' });
  play.move(plan, [{ transform: 'none' }, { transform: 'scale(1.07)', offset: 0.36 }, { transform: 'none' }], { at: lit, d: 420, fill: 'none' });
  play.move(part('halo'), [{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'none', offset: 0.35 }, { opacity: 0.35, transform: 'none' }], { at: lit, d: 900 });
  [...part('say').children].forEach((el, i) => play.from(el, { opacity: 0, transform: 'translateY(13px)' }, { at: lit + 90 + i * 90, d: 620, ease: CALM }));
  // Done is there all along and works; it lights up with the rest.
  play.move(screen.querySelector('.dark-card-button'), [{ opacity: 0.35 }, { opacity: 1 }], { at: lit, d: 500, ease: 'ease-in-out' });
}

// Done: the screen lifts away and your plan is there, answering taps already.
export function unlocksAway(screen) {
  if (!screen) return;
  settle(); // tapped early, what lifts is the finished screen
  playMotion((play) => {
    const copy = still(screen);
    copy.classList.add('unlocks--leaving');
    play.add(document.body, copy);
    copy.scrollTop = screen.scrollTop;
    play.move(copy, [{ transform: 'none' }, { transform: 'translateY(-104%)' }], { d: 640, ease: 'cubic-bezier(.5,0,.2,1)', fill: 'both' });
  });
}
