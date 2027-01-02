const SECOND_TAP_MS = 500;
const SAME_SPOT_PX = 30;

// For a tap that closes what it was on (End workout): a double tap's second half would land on the page underneath,
// where it opens whatever is there. That one, on the same spot, does nothing. Any other tap works at once, and so do a
// keyboard and a screen reader (no `detail`). For a card that OPENS under the finger: hooks/useSettled.js.
export function ignoreSecondTap(first) {
  if (!first?.detail) return;
  const { clientX, clientY } = first;
  const second = (event) => {
    if (!event.detail || Math.hypot(event.clientX - clientX, event.clientY - clientY) > SAME_SPOT_PX) return;
    event.preventDefault();
    event.stopPropagation();
  };
  // Not for the first tap itself, which is still on its way up.
  setTimeout(() => window.addEventListener('click', second, true));
  setTimeout(() => window.removeEventListener('click', second, true), SECOND_TAP_MS);
}
