import { useRef } from 'react';

/**
 * Handlers for a number box, so that what is typed replaces the number in it: tapping 95 and typing 100
 * gives 100, not 9105. Every box a number is typed into uses this one (regression run on lower,
 * 2026-12-26: only Log's did, so the timed review saved 9105 lb).
 *
 * `beforeSelect(event)` runs first, for a box that changes its text as it takes focus.
 */
export default function useSelectOnFocus(beforeSelect) {
  // Whether the press in progress is the one that focuses the box.
  const focusingPress = useRef(false);
  return {
    onFocus: (e) => {
      beforeSelect?.(e);
      e.target.select();
    },
    // WebKit clears a selection made on focus when the press that focused the box is let go, so typing 5
    // over an 8 gave 58. Only that press: a later one still places the caret.
    onMouseDown: (e) => {
      focusingPress.current = document.activeElement !== e.currentTarget;
    },
    onMouseUp: (e) => {
      if (focusingPress.current) e.preventDefault();
      focusingPress.current = false;
    },
  };
}
