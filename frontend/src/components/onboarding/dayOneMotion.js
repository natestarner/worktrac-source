import { playMotion, settle, still } from '../../lib/motion';
import { flightLayer, flyIntoTab } from '../shared/finishMotion';

// "Day 1" (WelcomeModal.jsx), picked by Nate from ten sketches on 2026-12-30. The 1 drops from the top of the screen
// and lands with its weight, the light comes on behind it, and on either button the card flies into Log, which is
// where day one happens. No turning and no confetti. Rules and reasons: docs/architecture/motion.md.

const CALM = 'cubic-bezier(.22,.7,.2,1)';
const FALL = 'cubic-bezier(.45,0,.9,.55)';
const KNOCK = 'cubic-bezier(.1,.8,.3,1)';
const LAND = 940;

export function dayOneIn(play, scrim) {
  const card = scrim.querySelector('.day-one');
  const part = (name) => card.querySelector(`.day-one-${name}`);
  const [day, one, digit, shade] = ['word', 'one', 'digit', 'shade'].map(part);
  const rise = (el, at) => play.from(el, { opacity: 0, transform: 'translateY(12px)' }, { at, d: 560, ease: CALM });

  play.move(scrim, [{ backgroundColor: 'rgba(20,18,16,0)' }, { backgroundColor: getComputedStyle(scrim).backgroundColor }], { d: 320, ease: 'ease-in-out' });
  // Measured before anything is set to move: the 1 starts just above the screen, whatever its height.
  const drop = digit.getBoundingClientRect().bottom + 20;
  play.from(card, { opacity: 0, transform: 'translateY(30px) scale(.97)' }, { at: 60, d: 480, ease: CALM });
  rise(day, 340);
  // It falls faster and faster, as a weight does, and its shadow draws together under it.
  play.move(digit, [{ transform: `translateY(${-drop}px)` }, { transform: 'none' }], { at: LAND - 440, d: 440, ease: FALL });
  play.move(shade, [{ opacity: 0, transform: 'scale(1.7,1)' }, { opacity: 1, transform: 'none' }], { at: LAND - 440, d: 440, ease: FALL });
  play.move(shade, [{ opacity: 1 }, { opacity: 1, offset: 0.2 }, { opacity: 0.2 }], { at: LAND, d: 620, ease: 'linear', fill: 'none' });
  // It hits: the card is knocked down at once and comes back.
  play.move(one, [{ transform: 'none', easing: KNOCK }, { transform: 'scale(1.03,.95)', offset: 0.16 }, { transform: 'scale(.995,1.01)', offset: 0.6 }, { transform: 'none' }], { at: LAND, d: 320, fill: 'none' });
  play.move(card, [{ transform: 'none', easing: KNOCK }, { transform: 'translateY(8px)', offset: 0.19, easing: 'cubic-bezier(.4,0,.4,1)' }, { transform: 'translateY(-1px)', offset: 0.72 }, { transform: 'none' }], { at: LAND, d: 330, fill: 'none' });
  play.move(day, [{ transform: 'none' }, { transform: 'translateY(-4px)', offset: 0.36 }, { transform: 'none' }], { at: LAND + 70, d: 260, fill: 'none' });
  // The nearest drawing hops first.
  [...card.querySelectorAll('.day-one-drawings > *')].reverse().forEach((el, i) => play.move(el, [{ transform: 'none', easing: 'cubic-bezier(.2,.7,.4,1)' }, { transform: `translateY(${i * 2 - 11}px)`, offset: 0.4, easing: 'cubic-bezier(.6,0,.8,.4)' }, { transform: 'none' }], { at: LAND + 25 + i * 55, d: 330, fill: 'none' }));
  play.move(digit, [{ color: 'var(--brand-card-ink)' }, { color: 'var(--brand-card-highlight)' }], { at: LAND + 20, d: 260, ease: 'ease-out' });
  play.move(part('light'), [{ opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'scale(1.06)', offset: 0.3, easing: 'ease-in-out' }, { opacity: 0.6, transform: 'none' }], { at: LAND, d: 1100, ease: 'linear' });
  rise(part('hello'), LAND + 180);
  rise(part('line'), LAND + 270);
  // The buttons are there all along and work; they light up with the rest.
  play.move(part('buttons'), [{ opacity: 0.35 }, { opacity: 1 }], { at: LAND + 60, d: 420, ease: 'ease-in-out' });
}

// Called while the card is still up. The app underneath is back at once; this is only a picture of the card leaving.
export function dayOneIntoLog(scrim) {
  const card = scrim?.querySelector('.day-one');
  if (!card) return;
  settle(); // tapped early, what flies is the finished card
  playMotion((play) => {
    const from = card.getBoundingClientRect();
    const layer = flightLayer(play);
    const dim = still(scrim);
    dim.replaceChildren(...dim.querySelectorAll('.day-one-you')); // their pill stays lit while the rest comes back
    dim.style.zIndex = 0;
    layer.append(dim);
    play.move(dim, [{ opacity: 1 }, { opacity: 0 }], { d: 380, ease: 'ease-in-out', fill: 'both' });
    flyIntoTab(play, layer, from, '/app/log', 'cubic-bezier(.6,0,.75,.8)').append(still(card));
  });
}
