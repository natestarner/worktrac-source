// The part of the screen a person can actually see, and keeping the field they are typing into
// inside it. The ONE place the app answers "where is the keyboard?" -- every dialog and every
// "scroll the field into view" goes through here, so they cannot disagree.
//
// Why it is needed: on an iPhone the keyboard does not shrink the page. Safari keeps the layout
// viewport full height and shows only part of it (the VISUAL viewport), panning that part to keep
// the focused field above the keyboard. A `position: fixed; inset: 0` overlay is sized to the
// layout viewport, so a dialog centred in it is partly under the keyboard, and when Safari pans to
// the field the dialog's header and top fields go off the top of the screen. The page behind is
// scroll-locked (index.css, `body:has([data-scroll-lock])`), so there was no way to scroll back to them: the Add
// exercise and New routine dialogs both did this (2026-11-08).
//
// The fix is to size every dialog to the visual viewport, not the layout one. Each open Modal calls
// `trackVisibleViewport` on its own scrim, which publishes the visible part as two custom
// properties ON THAT SCRIM, read by the scrim's own position and padding:
//   --visible-viewport-top     how far the visible part starts below the layout viewport's top
//   --visible-viewport-height  how tall the visible part is (the keyboard's top, when it is up)
// Where `visualViewport` is missing (jsdom, very old browsers) nothing is published and the scrim
// falls back to the full viewport, which is exactly the old behaviour.
//
// ⚠️ Only while a dialog is open, and only on the dialog (2026-11-27). It used to run app-wide from
// boot and publish on the ROOT element. Custom properties inherit, so every keyboard frame on any
// screen restyled the whole document -- for nothing once the Log search stopped reading them (#635).
// It was moved here as the leading suspect for History flickering in Safari (the list flashing
// blank, the sticky chrome vanishing) when the keyboard closed mid-scroll through
// ExerciseFilterBar's dismiss-on-drag: every drawn workout restyled on every frame of the fling.
// Don't publish on the root again, and start this only for what must stay in the visible part: a dialog, and the
// pill over a sign-up form (`onPage`, auth/YouPill.jsx), which left the screen with the page Safari moved up for the
// keyboard (Nate on a real iPhone, 2026-12-30). A shorter browser window does not show that: only the visual
// viewport shrinks, and `position: fixed` or `sticky` alone goes off with the rest.
//
// This is one code path on every platform. In the App Store app the WebView itself shrinks above
// the keyboard (`Keyboard.resize: "native"`), so the visual viewport simply equals the window and
// the properties describe the same box `inset: 0` already did.

const FIELD = 'input, textarea, select, [contenteditable="true"]';
// Breathing room kept between a revealed field and whatever edge it was revealed past, so its
// focus ring (drawn outside the border) is not clipped by that edge.
const EDGE_PX = 12;

function readPx(name) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name);
  return parseFloat(value) || 0;
}

// The visible band in client coordinates (what getBoundingClientRect reports).
function visibleBand() {
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  const height = vv ? vv.height : window.innerHeight;
  return { top, bottom: top + height };
}

// Starts publishing onto `scrim` (an open Modal's backdrop). Returns a function that stops. Called by
// Modal before its first paint, so a dialog opened with the keyboard already up is sized to it at
// once, not at the keyboard's next move.
//
// `onPage`: `scrim` is a head that stays at the top of the visible part while a field of its page is typed in, so
// that field is revealed clear of it (revealUnderHead).
export function trackVisibleViewport(scrim, { onPage = false } = {}) {
  const vv = window.visualViewport;
  if (!vv || !scrim) return () => {};
  let frame = 0;
  let lastHeight = null;

  const reveal = () => (onPage ? revealUnderHead(scrim) : revealFocusedField({ onPage: false }));
  const publish = () => {
    frame = 0;
    scrim.style.setProperty('--visible-viewport-top', `${vv.offsetTop}px`);
    scrim.style.setProperty('--visible-viewport-height', `${vv.height}px`);
    // The keyboard opening (or closing) is a height change. A dialog that has just been squeezed
    // into what is left may now hold its focused field below its own fold, so reveal it there.
    // Fields on the page are left to the browser: Safari already reveals those itself, and in the
    // app lib/native/keyboard.js does it (the plugin removes WebKit's own).
    if (lastHeight !== null && lastHeight !== vv.height) reveal();
    lastHeight = vv.height;
  };
  // A frame later, so layout has caught up with the change before anything is measured; and one
  // publish per frame however many events Safari sends while the keyboard animates.
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(publish);
  };
  // Moving to another field in the dialog with the keyboard already up resizes nothing.
  const fields = onPage ? document : scrim;
  const onFocusIn = () => requestAnimationFrame(reveal);

  // A head that takes its shorter size once somebody types leaves the page to move up under it.
  const resized = onPage && typeof ResizeObserver === 'function' ? new ResizeObserver(reveal) : null;
  resized?.observe(scrim);

  publish();
  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
  fields.addEventListener('focusin', onFocusIn);

  return () => {
    vv.removeEventListener('resize', schedule);
    vv.removeEventListener('scroll', schedule);
    fields.removeEventListener('focusin', onFocusIn);
    resized?.disconnect();
    if (frame) cancelAnimationFrame(frame);
    scrim.style.removeProperty('--visible-viewport-top');
    scrim.style.removeProperty('--visible-viewport-height');
  };
}

// Makes the focused text field visible, if it is not already. A field already in view never moves.
//   - Inside a Modal: scrolls the modal's own panel, clear of its sticky header.
//   - On the page (only when `onPage`): scrolls the page, clear of the sticky tab bar at the top and
//     of the SessionBar and the keyboard at the bottom.
export function revealFocusedField({ onPage = true } = {}) {
  const el = document.activeElement;
  if (!el?.matches?.(FIELD)) return;
  const panel = el.closest('[data-modal-panel]');
  if (panel) {
    revealInPanel(panel, el);
    return;
  }
  if (onPage) revealOnPage(el);
}

// The field's label stands over it, and is part of what has to be seen.
const LABEL_PX = 30;

function revealUnderHead(head) {
  const el = document.activeElement;
  if (!el?.matches?.(FIELD) || el.closest('[data-modal-panel]')) return;
  const rect = el.getBoundingClientRect();
  const top = head.getBoundingClientRect().bottom + LABEL_PX;
  const bottom = visibleBand().bottom - EDGE_PX;
  if (rect.top < top) window.scrollBy(0, rect.top - top);
  else if (rect.bottom > bottom) window.scrollBy(0, Math.min(rect.bottom - bottom, rect.top - top));
}

function revealInPanel(panel, el) {
  const rect = el.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const band = visibleBand();
  // The header is sticky and paints over the top of the panel's scrolled content.
  const header = panel.querySelector('[data-modal-header]');
  const top = Math.max(panelRect.top + (header ? header.getBoundingClientRect().height : 0), band.top) + EDGE_PX;
  const bottom = Math.min(panelRect.bottom, band.bottom) - EDGE_PX;
  // Too tall to fit (a big text area): show its top, where the caret starts.
  if (rect.top < top || rect.height > bottom - top) panel.scrollTop -= top - rect.top;
  else if (rect.bottom > bottom) panel.scrollTop += rect.bottom - bottom;
}

function revealOnPage(el) {
  const rect = el.getBoundingClientRect();
  const band = visibleBand();
  // The sticky .app-chrome paints over whatever scrolls beneath it. Measured, never guessed: its
  // height depends on how many people are in the household.
  const chrome = document.querySelector('.app-chrome');
  const top = Math.max(band.top, chrome ? chrome.getBoundingClientRect().bottom : 0);
  // SessionBar publishes its own height (frontend-core.md, "The bottom chrome"). In the app it rides
  // on top of the keyboard; in Safari it stays at the bottom of the layout viewport, behind it.
  const bottom = Math.min(band.bottom, window.innerHeight - readPx('--bottom-bar-height'));

  if (rect.top >= top && rect.bottom <= bottom) return;
  // Logged because a reveal is a scroll nobody asked for: when one fights another scroll, this line
  // is the only trace of it in the app's console.
  console.info(`[keyboard] reveal ${el.getAttribute('placeholder') ?? el.id ?? el.tagName} (field ${Math.round(rect.top)}-${Math.round(rect.bottom)}, visible ${Math.round(top)}-${Math.round(bottom)})`);
  el.scrollIntoView({ block: 'center' });
}
