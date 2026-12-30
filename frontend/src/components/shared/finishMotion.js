import { SOFT, boxIn, countIn, easeOut, node, playMotion, settle, still } from '../../lib/motion';

// Finishing a workout (EndWorkoutSheet.jsx): the card's numbers count in as the sheet comes up, a family's cards are
// dealt out, and on End the card flies into the History tab, which is where the workout went. The sheet's buttons work
// all along, and the workout has ended before anything flies. Rules and reasons: docs/architecture/motion.md.

export const FINISH_PACE = 1.3;

// The four circles of the mark, coming together in the card's corner.
const APART = [[-9, -9], [10, -8], [12, 9], [-10, 10]];

export function buildCard(play, card) {
  card.querySelectorAll('.brand-card__stat').forEach((stat, i) => {
    const at = 130 + i * 110;
    const value = stat.querySelector('.brand-card__value');
    play.from(value, { opacity: 0, transform: 'translateY(12px)' }, { at, d: 300 });
    play.from(stat.querySelector('.brand-card__label'), { opacity: 0 }, { at: at + 40, d: 260 });
    countIn(play, value, { at, d: 380, least: 5 });
  });
  // The words that carry the news light up last.
  card.querySelectorAll('.brand-card__headline em').forEach((words, i) => {
    const ink = { color: 'var(--brand-card-ink)' };
    play.move(words, [ink, { ...ink, offset: 0.3 }, { color: 'var(--brand-card-highlight)' }], { at: 600 + i * 130, d: 420, ease: 'linear' });
  });
  card.querySelectorAll('.brand-card__mark circle').forEach((circle, i) => {
    const [x, y] = APART[i % 4];
    play.move(circle, [{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { at: 280 + i * 50, d: 620, ease: SOFT });
  });
}

// The last workout of a program: the workouts count up, and each lift climbs from where it began.
export function buildProgramCard(play, card) {
  play.from(card.querySelector('.program-finished-kicker'), { opacity: 0 }, { at: 200, d: 260 });
  play.from(card.querySelector('.program-finished-name'), { opacity: 0, transform: 'translateY(8px)' }, { at: 230, d: 320 });
  countIn(play, card.querySelector('.program-finished-facts strong'), { at: 260, d: 620 });
  card.querySelectorAll('.program-finished-lifts li').forEach((lift, i) => {
    const at = 620 + i * 150;
    const to = lift.querySelector('[data-from]');
    play.from(lift, { opacity: 0, transform: 'translateX(-10px)' }, { at: at - 120, d: 300 });
    countIn(play, to, { at: at + 60, d: 420, from: Number(to?.dataset.from) || 0, ease: easeOut });
  });
}

const picture = (card) => {
  const copy = card.cloneNode(true);
  copy.removeAttribute('data-testid');
  copy.style.margin = 0;
  return copy;
};

// A family's cards, dealt onto a pile with yours on top, which then fans out into its pages. `who` is each page's
// { initial, color }.
export function dealCards(play, pager, who) {
  const strip = pager.querySelector('.summary-card-pager');
  const cards = [...strip.querySelectorAll('.summary-card-page')].map((page) => page.querySelector('.brand-card'));
  if (!cards[0]) return;
  const first = boxIn(cards[0], pager);
  const table = node('deal-table');
  table.setAttribute('aria-hidden', 'true');
  play.add(pager, table);
  const dealt = cards.map((card, i) => ({ card, i })).filter(({ card }) => card).slice(0, 4).reverse();
  dealt.forEach(({ card, i }, k) => {
    const at = 110 + k * 120;
    const held = node('deal-card', { left: `${first.x}px`, top: `${first.y}px`, width: `${first.w}px`, height: `${first.h}px` });
    held.append(picture(card));
    const badge = node('deal-who', { background: who[i]?.color }, { text: who[i]?.initial ?? '' });
    held.append(badge);
    table.append(held);
    const rest = `translate(${i * 6}px,${-i * 6}px) rotate(${[0, 1, -1.2, 1.5][i]}deg)`;
    play.move(held, [{ transform: 'translateY(36px) rotate(2.5deg) scale(.97)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: rest, opacity: 1 }], { at, d: 300, fill: 'both' });
    if (i) play.move(held, [{ transform: rest, opacity: 1 }, { transform: `translateX(${Math.min(i, 1.5) * first.w * 0.5}px)`, opacity: 0 }], { at: 800, d: 320, ease: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    play.move(badge, [{ opacity: 1 }, { opacity: 0 }], { at: 940, d: 200, fill: 'forwards' });
  });
  play.move(strip, [{ opacity: 0 }, { opacity: 0, offset: 0.99 }, { opacity: 1 }], { d: 800, ease: 'linear' });
}

// A tab's icon on screen now: along the bottom of a phone, across the top elsewhere, or none.
function tabOf(path) {
  const tab = document.querySelector(`.tabs-nav-bar a[href="${path}"]`);
  const icon = tab?.querySelector('.tab-icon');
  return [icon, tab].find((el) => el?.offsetWidth > 0) ?? null;
}

// The layer a card flies on: over everything, and never touchable.
export function flightLayer(play) {
  const layer = node('file-away');
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  return play.add(document.body, layer);
}

// What was at `from` (its place on the screen) lifts, shrinks and lands in a tab, which gives a little. Returns the
// box that flies, for the caller to put the card's picture in. With no tab on screen it just lifts and is gone.
export function flyIntoTab(play, layer, from, path, across = 'cubic-bezier(.3,0,.3,1)') {
  const tab = tabOf(path);
  const wide = node('file-away-cards', { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  const pile = node('file-away-pile');
  wide.append(pile);
  layer.append(wide);
  if (!tab) {
    play.move(pile, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-22px) scale(.94)', opacity: 0 }], { d: 300, fill: 'both' });
    return pile;
  }
  const to = tab.getBoundingClientRect();
  const [tx, ty] = [to.left + to.width / 2, to.top + to.height / 2];
  const dx = tx - (from.left + from.width / 2);
  const dy = ty - (from.top + from.height / 2);
  play.move(wide, [{ transform: 'none' }, { transform: `translateX(${dx}px)` }], { d: 480, ease: across, fill: 'both' });
  play.move(pile, [
    { transform: 'none', opacity: 1 },
    { transform: 'translateY(-22px) scale(.86)', opacity: 1, offset: 0.28, easing: 'cubic-bezier(.5,0,.8,.6)' },
    { transform: `translateY(${dy}px) scale(.07)`, opacity: 1, offset: 0.97 },
    { transform: `translateY(${dy}px) scale(.05)`, opacity: 0 },
  ], { d: 480, ease: 'ease-out', fill: 'both' });
  const land = 440;
  play.move(tab, [{ transform: 'none' }, { transform: 'translateY(3px) scale(1.24)', offset: 0.35 }, { transform: 'none' }], { at: land, d: 300, ease: 'ease-out', fill: 'none' });
  const halo = node('file-away-halo', { left: `${tx}px`, top: `${ty}px` });
  layer.append(halo);
  play.move(halo, [{ transform: 'scale(.4)', opacity: 0.5 }, { transform: 'scale(2.4)', opacity: 0 }], { at: land, d: 460, fill: 'forwards' });
  return pile;
}

// The sheet as it stood, while it leaves.
function leavingSheet(panel) {
  const scrim = still(panel.parentElement);
  const copy = scrim.querySelector('.modal-panel');
  scrim.style.animation = copy.style.animation = 'none';
  scrim.style.zIndex = 0;
  copy.querySelectorAll('.brand-card').forEach((card) => { card.style.visibility = 'hidden'; });
  return { scrim, panel: copy };
}

// On End: the card lifts off the sheet and drops into History. Called while the sheet is still on screen; everything
// after it is drawn on a layer of its own, so the app underneath is already back and answering taps.
export function fileAway(sheet) {
  const panel = sheet?.closest('.modal-panel');
  const cards = [...(sheet?.querySelectorAll('.brand-card') ?? [])];
  if (!panel || cards.length === 0) return;
  // An early End finds the numbers still counting: what flies is the finished card.
  settle();
  playMotion((play) => {
    // Whichever card is up: a family's others are pages to its side.
    const up = panel.getBoundingClientRect();
    const seen = cards.find((c) => { const { left, width } = c.getBoundingClientRect(); return left + width / 2 > up.left && left + width / 2 < up.right; }) ?? cards[0];
    const from = seen.getBoundingClientRect();
    const { scrim, panel: leaving } = leavingSheet(panel);
    const layer = flightLayer(play);
    layer.append(scrim);
    leaving.scrollTop = panel.scrollTop;

    const isSheet = up.bottom >= window.innerHeight - 1;
    play.move(scrim, [{ backgroundColor: getComputedStyle(panel.parentElement).backgroundColor }, { backgroundColor: 'rgba(28,27,25,0)' }], { d: 260, fill: 'both' });
    play.move(leaving, [{ transform: 'none', opacity: 1 }, isSheet ? { transform: 'translateY(105%)', opacity: 1 } : { transform: 'translateY(12px) scale(.97)', opacity: 0 }], { d: isSheet ? 260 : 180, ease: 'cubic-bezier(.4,0,1,.7)', fill: 'both' });

    const pile = flyIntoTab(play, layer, from, '/app/history');
    [seen, ...cards.filter((c) => c !== seen)].slice(0, 4).forEach((card, i) => {
      const copy = picture(card);
      pile.prepend(copy);
      if (i) play.move(copy, [{ transform: 'none' }, { transform: `translate(${i * 7}px,${-i * 7}px) rotate(${i * 2}deg)` }], { d: 160, fill: 'both' });
    });
  }, { slower: FINISH_PACE });
}
