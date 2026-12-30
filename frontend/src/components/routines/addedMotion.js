import { useArrival } from '../../hooks/useArrival';
import { OUT, node } from '../../lib/motion';

// Adding a shared routine or program: it is the same one, so it is the same card. The dark cover settles into the page
// of your own copy, its pictures moving to their new places (docs/architecture/motion.md).
//
// The page it leaves and the page it opens are two routes, so the cover is measured and copied on the way out
// (`leaveCover`) and picked up by the next page to open (`useSettledIn`), if that is at once.

const SOON_MS = 1500;
const D = 320;
const SETTLE = 'cubic-bezier(.35,0,.1,1)';
let left = null;

// The creator's photo, or the exercises' drawings: the same ones, in the same order, on both pages.
const ON_COVER = '.shared-cover-photo, .shared-cover-drawings .routine-drawing';
const ON_PAGE = '.routine-page-photo, .routine-page-strip .routine-drawing';

const isPhoto = (el) => el.classList.contains('cover-picture');
const typeOf = (el) => {
  const { fontWeight, fontSize, lineHeight, letterSpacing, fontFamily, textWrap } = getComputedStyle(el);
  return { fontWeight, fontSize, lineHeight, letterSpacing, fontFamily, textWrap };
};

export function leaveCover() {
  const cover = document.querySelector('.shared-cover');
  const box = cover?.getBoundingClientRect();
  // Scrolled down to the steps, the cover isn't what you are looking at.
  left = null;
  if (!box || box.bottom <= box.height / 2) return;
  const copy = cover.cloneNode(true);
  copy.querySelectorAll('img').forEach((img) => { img.decoding = 'sync'; });
  left = {
    cover: copy,
    box,
    pictures: [...cover.querySelectorAll(ON_COVER)].map((el) => el.getBoundingClientRect()),
    type: [...cover.querySelectorAll('h1')].map(typeOf),
    at: performance.now(),
  };
}

function takeCover() {
  const was = left;
  left = null;
  return was && performance.now() - was.at < SOON_MS ? was : null;
}

export function settleIn(play, page, was) {
  const title = page.querySelector('.routine-page-title');
  if (!title) return;
  const base = page.getBoundingClientRect();
  const under = page.querySelector('.routine-page-meta') ?? title;
  const cut = Math.max(0, was.box.height - (under.getBoundingClientRect().bottom + 10 - was.box.top));

  page.setAttribute('data-settling', '');
  play.undo(() => page.removeAttribute('data-settling'));
  const { cover } = was;
  cover.className = 'shared-cover settling-cover';
  cover.setAttribute('aria-hidden', 'true');
  // Its name again, so the page keeps one heading, in the type it had.
  cover.querySelectorAll('h1').forEach((h, i) => h.replaceWith(node(h.className, { display: 'block', ...was.type[i] }, { text: h.textContent })));
  Object.assign(cover.style, { left: `${was.box.left - base.left}px`, top: `${was.box.top - base.top}px`, width: `${was.box.width}px`, height: `${was.box.height}px` });
  cover.querySelectorAll(ON_COVER).forEach((el) => { el.style.visibility = 'hidden'; });
  play.add(page, cover);
  cover.querySelectorAll('.shared-cover-head, .shared-cover-facts').forEach((words) => play.move(words, [{ opacity: 1 }, { opacity: 0 }], { d: 110, fill: 'forwards' }));
  play.move(cover, [
    { opacity: 1, clipPath: 'inset(0 0 0 0 round 16px)' },
    { opacity: 0, clipPath: `inset(0 0 ${cut}px 0 round 16px)` },
  ], { at: 20, d: D - 20, ease: 'cubic-bezier(.4,0,.4,1)', fill: 'both' });

  // What moves is drawn over the cover while it fades.
  const words = [page.querySelector('.type-line'), title, ...page.querySelectorAll('.routine-page-meta, .routine-page-meta-extra')].filter(Boolean);
  const onCover = [...cover.querySelectorAll(ON_COVER)];
  [...page.querySelectorAll(ON_PAGE)].slice(0, was.pictures.length).forEach((el, i) => {
    // A cover whose photo never came shows the drawings, and the page may still be waiting for the photo.
    if (isPhoto(el) !== isPhoto(onCover[i])) return;
    const to = el.getBoundingClientRect();
    const from = was.pictures[i];
    if (!to.width || !from.width) return;
    // The page's own photo is still being read from the cache; the one on the cover was already drawn.
    const drawn = isPhoto(el) && onCover[i].querySelector('img:not(.is-coming)');
    if (drawn) play.add(el, drawn);
    play.move(el, [
      { transformOrigin: '0 0', transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width})` },
      { transformOrigin: '0 0', transform: 'none' },
    ], { d: D, ease: SETTLE });
  });
  words.forEach((el) => play.from(el, { opacity: 0, transform: 'translateY(6px)' }, { at: 130, d: 210, ease: OUT }));

  const tab = document.querySelector('.tabs-nav-bar a[href="/app/routines"] .tab-icon');
  if (tab?.offsetWidth > 0) {
    play.move(tab, [{ transform: 'none' }, { transform: 'translateY(-2px) scale(1.18)', offset: 0.4 }, { transform: 'none' }], { at: 120, d: 320, ease: 'ease-out', fill: 'none' });
  }
}

// A ref for the page of the copy: it settles in when it was opened by adding it, and is simply there otherwise.
export function useSettledIn() {
  return useArrival((play, page) => {
    const was = takeCover();
    if (!was) return;
    // The page opens at its top (it says so itself, a moment later), and the cover starts where it was on screen.
    window.scrollTo(0, 0);
    settleIn(play, page, was);
  });
}
