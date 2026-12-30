import { OUT, canMove, easeOut, node, playMotion, settle, still } from '../../lib/motion';

// The new account's way in: the sign-up page drops away, the app is there, and the pill the person has been filling
// in glides to its place in the person bar, once. Day 1 opens after it has landed (AppShell.jsx), so two things never
// move at once. Rules and reasons: docs/architecture/motion.md.
//
// Called while the sign-up page is still up, just before it navigates. What moves is only pictures on a layer of
// their own; the app underneath is already there. Wherever the app opens (Log, a shared routine) and whatever the size, the pill
// goes to the one on screen; on billing, where a trainer starts, there are no names and it leaves with its page. If none comes, the picture is simply gone.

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

// A signed-out page opens at its top, however far down the one before it was left (Nate, 2026-12-30: "Sign up" from a
// scrolled sign-in page opened with the pill and the name out of sight). At once, before it is first drawn, so nobody
// sees it move. Between the form and the code page turnSignUpPage does it instead.
export function openAtTop(page) {
  if (!turning && !turnedTo.has(page) && window.scrollY > 0) glideToTop(page, 'instant');
}

// The page that has come, brought to its top if the one before it was left scrolled. Asked again if nothing came of it
// (Safari drops a scroll while its keyboard moves), and never once the person has touched the page: a code box that
// moves under a finger gets no Paste (docs/architecture/native-apps-reference.md).
const TOUCHES = ['pointerdown', 'touchstart', 'wheel', 'keydown'];

const ASK_AGAIN_MS = 160;
const GIVE_UP_MS = 900;

function glideToTop(page, behavior = canMove() ? 'smooth' : 'instant') {
  const started = performance.now();
  let [was, movedAt] = [NaN, -Infinity];
  let touched = false;
  const touch = () => { touched = true; };
  TOUCHES.forEach((type) => window.addEventListener(type, touch, { capture: true, passive: true }));
  const look = () => {
    const now = performance.now();
    if (window.scrollY <= 0 || touched || !page.isConnected || now - started > GIVE_UP_MS) {
      TOUCHES.forEach((type) => window.removeEventListener(type, touch, { capture: true }));
      if (window.scrollY <= 0) page.style.minHeight = '';
      return;
    }
    if (window.scrollY !== was && !Number.isNaN(was)) movedAt = now;
    was = window.scrollY;
    if (now - movedAt > ASK_AGAIN_MS) {
      movedAt = now;
      window.scrollTo({ top: 0, behavior });
    }
    requestAnimationFrame(look);
  };
  look();
}

// From one sign-up page to the next, or `back`: the pill stays just where it is while the page changes under it (Nate,
// 2026-12-30: "could be smoother"). The page left behind dissolves into the one that has come, and what is
// written on it moves a little the way the person is going.
//
// Called just before the page navigates. Nothing scrolls until the new page is there: a phone's page that was left
// scrolled changes where it stands, and only then goes to its top (Nate, 2026-12-30, after a scroll under the spinning
// button: "wait until the email code screen is rendered"). Nothing here follows the keyboard or Safari's view either: a
// script that did was a frame late (YouPill.jsx).
const TURN = { d: 420, ease: OUT };
const ASIDE = 28;
let turning = false;
const turnedTo = new WeakSet(); // pages whose top is the turn's to find

export function turnSignUpPage({ back = false } = {}) {
  const page = document.querySelector('.auth-page');
  const pill = page?.querySelector('[data-you-pill]');
  if (!pill) return;
  settle();
  turning = true;
  // A shorter page would be thrown to its own end: on a phone, where the sheet runs down the page, it keeps this one's
  // height until it is at its top.
  const root = document.documentElement;
  const height = window.scrollY > 0 && dropsAway(page.querySelector('.auth-sheet')) ? `${root.scrollHeight}px` : '';
  root.style.minHeight = height;
  const until = performance.now() + 1000;
  const whenCome = (then, otherwise) => {
    const next = document.querySelector('.auth-page');
    if (next !== page || performance.now() >= until) turning = false;
    if (next && next !== page) {
      turnedTo.add(next);
      next.style.minHeight = height;
      root.style.minHeight = '';
      then(next);
    } else if (turning) requestAnimationFrame(() => whenCome(then, otherwise));
    else {
      root.style.minHeight = '';
      otherwise();
    }
  };
  if (!canMove()) {
    requestAnimationFrame(() => whenCome(glideToTop, () => {}));
    return;
  }
  const from = pill.getBoundingClientRect();
  const scale = from.height / pill.offsetHeight;
  const layer = pictureOf(page, pill, from);
  layer.classList.add('you-turn');
  document.body.append(layer);
  const turn = (next) => {
    const to = next.querySelector('[data-you-pill]');
    if (!to) {
      layer.remove();
      return;
    }
    playMotion((play) => {
      const sheet = next.querySelector('.auth-sheet');
      play.undo(() => {
        to.style.visibility = '';
        layer.remove();
        if (next.isConnected) glideToTop(next);
      });

      const copy = layer.querySelector(':scope > .you-flight-pill');
      const goal = to.getBoundingClientRect();
      to.style.visibility = 'hidden';
      play.tween(0, TURN.d, (p) => {
        copy.style.transform = `translate(${(goal.left - from.left) * p}px,${(goal.top - from.top) * p}px) scale(${scale * (1 + (goal.height / from.height - 1) * p)})`;
      }, easeOut);

      const side = back ? -ASIDE : ASIDE;
      const old = layer.querySelector('.you-flight-page');
      const oldSheet = old.querySelector('.auth-sheet');
      play.move(old, [{ opacity: 1 }, { opacity: 0 }], { d: 240, ease: 'ease-in-out', fill: 'both' });
      for (const part of oldSheet.children) play.move(part, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${-side / 2}px)`, opacity: 0 }], { d: 130, ease: 'ease-in', fill: 'both' });
      for (const part of sheet.children) play.from(part, { opacity: 0, transform: `translateX(${side}px)` }, { at: 110, d: 310 });
    });
    if (layer.isConnected && !canMove()) layer.remove();
  };
  // Two frames more, for its pill to take its size.
  requestAnimationFrame(() => whenCome((next) => requestAnimationFrame(() => requestAnimationFrame(() => turn(next))), () => layer.remove()));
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
      else if (document.querySelector('.page-topbar')) leaveWith(layer);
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

// The app opened on billing, a page with no names: the pill goes with the page it was on, at once.
function leaveWith(layer) {
  playMotion((play) => {
    play.undo(() => drop(layer));
    leave(play, layer);
    play.move(layer.querySelector('.you-flight-pill'), [{ opacity: 1 }, { opacity: 0 }], { d: 320, ease: 'ease-in-out', fill: 'both' });
    play.when(480, () => {});
  });
  if (layer.isConnected && !canMove()) drop(layer);
}

const dropsAway = (sheet) => !!sheet && getComputedStyle(sheet).getPropertyValue('--sheet').trim() === 'drops';

// On a phone the sheet drops and the color behind it goes; anywhere wider the page fades.
function leave(play, layer) {
  const page = layer.querySelector('.you-flight-page');
  const sheet = page.querySelector('.auth-sheet');
  const cover = layer.querySelector('.signing-in-overlay');
  if (cover) play.move(cover, [{ opacity: 1 }, { opacity: 0 }], { d: 320, ease: 'ease-in-out', fill: 'both' });
  if (cover || !dropsAway(sheet)) {
    if (cover) page.style.visibility = 'hidden';
    play.move(page, [{ opacity: 1 }, { opacity: 0 }], { d: 380, ease: 'ease-in-out', fill: 'both' });
    return;
  }
  play.move(page, [{ backgroundColor: getComputedStyle(page).backgroundColor }, { backgroundColor: 'transparent' }], { d: 420, ease: 'ease-in-out', fill: 'both' });
  for (const behind of page.querySelectorAll('.you, .auth-scene')) play.move(behind, [{ opacity: 1 }, { opacity: 0 }], { d: 320, ease: 'ease-in-out', fill: 'both' });
  play.move(sheet, [{ transform: 'none' }, { transform: `translateY(${window.innerHeight - sheet.getBoundingClientRect().top + 40}px)` }], { d: 480, ease: 'cubic-bezier(.5,0,.8,.5)', fill: 'both' });
}
