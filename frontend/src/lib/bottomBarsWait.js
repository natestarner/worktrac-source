// Keeps the bottom bars away until the tap that ends typing is over.
//
// While a field is typed in, index.css hides the session bar and a phone's tabs. A tap on Log set
// takes the focus from the field when the finger goes DOWN, so the bars came back between the finger's
// down and up, over the button, and the browser then sent no click at all: the set was not logged and
// nothing said so. In the iPhone app the page ends at the keyboard, so Log set is often right where
// they land.
//
// `data-bars-wait` on the root is a second reason for the same CSS to hide them. The CSS stays the one
// place that decides which fields hide the bars: this only asks whether one is hidden now.

const BARS = '.session-bar, .tabs-nav-bar';
// iPhone Safari sends the click after the finger lifts, and a press that became a scroll sends none.
const CLICK_WAIT_MS = 400;

export function installBottomBarsWait() {
  const root = document.documentElement;
  let timer = 0;

  const clear = () => {
    clearTimeout(timer);
    delete root.dataset.barsWait;
  };
  const clearAfter = (ms) => {
    if (root.dataset.barsWait === undefined) return;
    clearTimeout(timer);
    timer = setTimeout(clear, ms);
  };
  const onDown = () => {
    clearTimeout(timer);
    const hidden = [...document.querySelectorAll(BARS)].some((bar) => getComputedStyle(bar).display === 'none');
    if (hidden) root.dataset.barsWait = '';
  };
  const onUp = () => clearAfter(CLICK_WAIT_MS);
  // After the click's own handlers.
  const onClick = () => clearAfter(0);

  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onUp, true);
  document.addEventListener('click', onClick, true);
  return () => {
    clear();
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onUp, true);
    document.removeEventListener('click', onClick, true);
  };
}
