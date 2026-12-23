import IconButton from './IconButton';
import { IconChevronLeft, IconChevronRight } from './icons';

// The pair of arrows for a sideways row of cards, for someone with a mouse: the row has no scrollbar
// and a wheel doesn't move it, so without these its last cards could be seen but not reached (Nate,
// 2026-12-23). Shown by index.css only where the pointer is a mouse or trackpad; a finger swipes.
//
// `scroll` is useSideScroll's answer. Nothing renders while the whole row is in view. At an end the
// arrow is aria-disabled rather than disabled, which would drop the keyboard's focus mid-row.
export default function ScrollArrows({ scroll, noun }) {
  if (!scroll.left && !scroll.right) return null;
  return (
    <span className="scroll-arrows">
      <IconButton
        icon={IconChevronLeft}
        label={`Scroll ${noun} left`}
        className="scroll-arrow"
        aria-disabled={!scroll.left}
        onClick={() => scroll.left && scroll.move(-1)}
      />
      <IconButton
        icon={IconChevronRight}
        label={`Scroll ${noun} right`}
        className="scroll-arrow"
        aria-disabled={!scroll.right}
        onClick={() => scroll.right && scroll.move(1)}
      />
    </span>
  );
}
