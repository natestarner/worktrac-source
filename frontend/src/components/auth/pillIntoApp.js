import { OUT, canMove, easeOut, node, playMotion, settle, still } from '../../lib/motion';

// The new account's way in: the sign-up page drops away, the app is there, and the pill the person has been filling
// in glides to its place in the person bar, once. Day 1 opens after it has landed (AppShell.jsx), so two things never
// move at once. Rules and reasons: docs/architecture/motion.md.
//
// Called while the sign-up page is still up, just before it navigates. What moves is only pictures on a layer of
// their own; the app underneath is already there. Wherever the app opens (Log, billing for a trainer, a shared
// routine) and whatever the size, the pill goes to the one on screen. If none comes, the picture is simply gone.

const GLIDE = 'cubic-bezier(.35,0,.1,1)';
const WAIT_MS = 2500;
const BEAT_MS = 320; // long enough to see where it went

let flying = false;
const listeners = new Set();
export const isPillFlying = () => flying;
export function onPillFlight(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function setFlying(next) {
  flying = next;
  listeners.forEach((listener) => listener());
}

// Day 1 dims the app but not the person's own pill, which has just been put there: a picture of it in `holder`, over
// the dimming and under the card. Not where the card would cover part of it. Returns the way to stop.
export function keepPillLit(holder, card) {
  const show = () => {
    const pill = pillInBar();
    const box = pill?.getBoundingClientRect();
    const covered = !box?.width || (box.bottom > card.offsetTop && box.right > card.offsetLeft && box.left < card.offsetLeft + card.offsetWidth);
    if (covered) {
      holder.replaceChildren();
      return;
    }
    const copy = still(pill);
    copy.removeAttribute('data-person');
    copy.removeAttribute('title');
    place(copy, box, box.width, box.height);
    holder.replaceChildren(copy);
  };
  show();
  window.addEventListener('resize', show);
  return () => window.removeEventListener('resize', show);
}

// The raised pill in the person bar, and never one standing in a picture.
export const pillInBar = () => document.querySelector('.person-pill-scroll > .person-pill--on[data-person]');

// From one sign-up page to the next, or `back`: the pill stays just where it is while the page changes under it (Nate,
// 2026-12-30: "could be smoother"). The page left behind dissolves into the one that has come, the sheet goes to its
// new height, and what is written on it moves a little the way the person is going.
//
// Called just before the page navigates. The keyboard may close, open or stay meanwhile, and Safari moves the page for
// it, so everything is held to the visible part of the screen and not to the page.
const TURN = { d: 420, ease: OUT };
const ASIDE = 28;

export function turnSignUpPage({ back = false } = {}) {
  const page = document.querySelector('.auth-page');
  const pill = page?.querySelector('[data-you-pill]');
  if (!pill || !canMove()) return;
  settle();
  const seenTop = () => window.visualViewport?.offsetTop ?? 0;
  const [from, sheetFrom, topFrom] = [pill.getBoundingClientRect(), page.querySelector('.auth-sheet').getBoundingClientRect().top, seenTop()];
  const scale = from.height / pill.offsetHeight;
  const layer = pictureOf(page, pill, from);
  layer.classList.add('you-turn');
  document.body.append(layer);
  const until = performance.now() + 1000;
  // Where the old page stood on the screen, whatever the keyboard does to the new one.
  const hold = () => {
    layer.style.transform = `translateY(${seenTop() - topFrom}px)`;
  };
  let settled = 0;
  const look = () => {
    hold();
    const next = document.querySelector('.auth-page');
    const come = next !== page && next?.querySelector('[data-you-pill]');
    // Two frames more, for the page to be scrolled to its top and its pill to take its size.
    if (!come || (settled += 1) < 3) {
      if (performance.now() < until && next) requestAnimationFrame(look);
      else layer.remove();
      return;
    }
    playMotion((play) => {
      const to = next.querySelector('[data-you-pill]');
      const sheet = next.querySelector('.auth-sheet');
      play.undo(() => {
        to.style.visibility = '';
        layer.remove();
      });

      // The pill goes to wherever the new one stands, which is where it was unless its size changed. Followed all the
      // way, since the page may still be moved for the keyboard; believed once it has stood still for a frame.
      const copy = layer.querySelector(':scope > .you-flight-pill');
      to.style.visibility = 'hidden';
      const start = { x: from.left, y: from.top - topFrom, h: from.height };
      let [last, goal] = [null, null];
      play.tween(0, TURN.d, (p) => {
        hold();
        const { left, top, height } = to.getBoundingClientRect();
        const seen = { x: left, y: top - seenTop(), h: height };
        if (!goal || (last && Math.abs(last.y - seen.y) < 1)) goal = seen;
        last = seen;
        copy.style.transform = `translate(${(goal.x - start.x) * p}px,${(goal.y - start.y) * p}px) scale(${scale * (1 + (goal.h / start.h - 1) * p)})`;
      }, easeOut);

      const side = back ? -ASIDE : ASIDE;
      const old = layer.querySelector('.you-flight-page');
      const oldSheet = old.querySelector('.auth-sheet');
      const topNow = seenTop();
      // Only where its edge was in sight: a form scrolled up under the head has none to move.
      const [edge, edgeNow, head] = [sheetFrom - topFrom, sheet.getBoundingClientRect().top - topNow, old.querySelector('.you').offsetHeight];
      const rise = getComputedStyle(sheet).getPropertyValue('--sheet').trim() === 'drops' && edge > head - 2 ? edge - edgeNow : 0;
      if (rise < 0) {
        // On its way down it still reaches the bottom of the screen.
        sheet.style.boxShadow = `0 ${-rise}px 0 var(--color-surface)`;
        play.undo(() => { sheet.style.boxShadow = ''; });
      }
      play.move(old, [{ opacity: 1 }, { opacity: 0 }], { d: 240, ease: 'ease-in-out', fill: 'both' });
      play.move(oldSheet, [{ transform: 'none' }, { transform: `translateY(${-rise}px)` }], { ...TURN, fill: 'both' });
      play.move(sheet, [{ transform: `translateY(${rise}px)` }, { transform: 'none' }], TURN);
      for (const part of oldSheet.children) play.move(part, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${-side / 2}px)`, opacity: 0 }], { d: 130, ease: 'ease-in', fill: 'both' });
      for (const part of sheet.children) play.from(part, { opacity: 0, transform: `translateX(${side}px)` }, { at: 110, d: 310 });
    });
    if (layer.isConnected && !canMove()) layer.remove();
  };
  requestAnimationFrame(look);
}

export function pillIntoApp() {
  settle();
  const page = document.querySelector('.auth-page');
  const pill = page?.querySelector('[data-you-pill]');
  if (!pill || !canMove() || flying) return;
  let layer = null;
  try {
    const from = pill.getBoundingClientRect();
    layer = pictureOf(page, pill, from);
    document.body.append(layer);
    setFlying(true);
    const started = performance.now();
    const look = () => {
      const to = pillInBar();
      if (to?.offsetWidth) land(layer, from, to);
      else if (performance.now() - started < WAIT_MS) requestAnimationFrame(look);
      else drop(layer);
    };
    requestAnimationFrame(look);
  } catch {
    drop(layer);
  }
}

function drop(layer) {
  layer?.remove();
  setFlying(false);
}

function pictureOf(page, pill, from) {
  const layer = node('file-away you-flight');
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  const at = page.getBoundingClientRect();
  const was = still(page);
  Object.assign(was.style, { position: 'absolute', top: `${at.top}px`, left: `${at.left}px`, width: `${at.width}px` });
  was.classList.add('you-flight-page');
  // What was typed is not part of a copy, and the fields would be seen to empty.
  const typed = page.querySelectorAll('input');
  was.querySelectorAll('input').forEach((input, i) => { input.value = typed[i].value; });
  was.querySelector('[data-you-pill]').style.visibility = 'hidden';
  layer.append(was);
  // It took so long that the page was covered: the cover is what leaves.
  const cover = document.querySelector('.signing-in-overlay--shown');
  if (cover) layer.append(still(cover));
  const waiting = still(pill);
  const scale = from.height / pill.offsetHeight;
  place(waiting, from, from.width / scale, pill.offsetHeight);
  waiting.style.transform = `scale(${scale})`;
  layer.append(waiting);
  return layer;
}

// A hair wider than it measures: a pixel short and the name ends in dots.
function place(copy, box, width, height) {
  copy.classList.add('you-flight-pill');
  Object.assign(copy.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${Math.ceil(width)}px`, height: `${height}px` });
}

function land(layer, from, to) {
  playMotion((play) => {
    play.undo(() => {
      to.style.visibility = '';
      drop(layer);
    });
    const box = to.getBoundingClientRect();
    const copy = still(to);
    copy.removeAttribute('data-person');
    place(copy, box, box.width, box.height);
    layer.querySelector('.you-flight-pill').replaceWith(copy);
    to.style.visibility = 'hidden';

    const [dx, dy, scale] = [from.left - box.left, from.top - box.top, from.height / box.height];
    const d = Math.min(860, 640 + Math.hypot(dx, dy) * 0.18);
    play.move(copy, [{ transform: `translate(${dx}px,${dy}px) scale(${scale})` }, { transform: 'none' }], { at: 140, d, ease: GLIDE, fill: 'both' });
    leave(play, layer);
    // What stands beside it in the bar comes after it, out of its way.
    for (const next of to.parentElement.children) if (next !== to) play.from(next, { opacity: 0 }, { at: d - 40, d: 260 });
    play.when(140 + d + BEAT_MS, () => {});
  });
  // Nothing could be set up: playMotion has put everything back but this.
  if (layer.isConnected && !canMove()) drop(layer);
}

// On a phone the sheet drops and the color behind it goes; anywhere wider the page fades.
function leave(play, layer) {
  const page = layer.querySelector('.you-flight-page');
  const sheet = page.querySelector('.auth-sheet');
  const cover = layer.querySelector('.signing-in-overlay');
  if (cover) play.move(cover, [{ opacity: 1 }, { opacity: 0 }], { d: 320, ease: 'ease-in-out', fill: 'both' });
  if (cover || !sheet || getComputedStyle(sheet).getPropertyValue('--sheet').trim() !== 'drops') {
    if (cover) page.style.visibility = 'hidden';
    play.move(page, [{ opacity: 1 }, { opacity: 0 }], { d: 380, ease: 'ease-in-out', fill: 'both' });
    return;
  }
  play.move(page, [{ backgroundColor: getComputedStyle(page).backgroundColor }, { backgroundColor: 'transparent' }], { d: 420, ease: 'ease-in-out', fill: 'both' });
  play.move(page.querySelector('.you'), [{ opacity: 1 }, { opacity: 0 }], { d: 320, ease: 'ease-in-out', fill: 'both' });
  play.move(sheet, [{ transform: 'none' }, { transform: `translateY(${window.innerHeight - sheet.getBoundingClientRect().top + 40}px)` }], { d: 480, ease: 'cubic-bezier(.5,0,.8,.5)', fill: 'both' });
}
