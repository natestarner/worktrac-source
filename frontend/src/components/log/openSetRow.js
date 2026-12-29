import { SOFT, playMotion } from '../../lib/motion';

// A set just logged: the list makes room, the set slides down into it, and the row keeps a little warmth for a moment
// so it can be found when you look back at the phone (docs/architecture/motion.md). A ref for the new row.
//
// Each row moves by itself, so sets logged in quick succession never wait for one another, and Log set sits above the
// list, so nothing here moves it.

const LOG_PACE = 1.35;
// Starts gently: the app is still drawing the rest of the screen in the first frames after the tap.
const EASE = 'cubic-bezier(.4,0,.1,1)';
const opened = new WeakSet();

export function openSetRow(row) {
  if (!row || opened.has(row)) return;
  opened.add(row);
  playMotion((play) => {
    const height = row.offsetHeight;
    row.style.overflow = 'hidden';
    play.undo(() => { row.style.overflow = ''; });
    play.move(row, [
      { height: 0, minHeight: 0, paddingTop: 0, paddingBottom: 0, opacity: 0 },
      { height: `${height}px`, minHeight: 0, opacity: 1 },
    ], { d: 300, ease: EASE });
    play.move(row.firstElementChild, [{ transform: 'translateY(-14px)' }, { transform: 'none' }], { d: 340, ease: EASE });
    play.move(row.querySelector('.set-number-circle'), [
      { transform: 'scale(.4)', backgroundColor: 'var(--color-highlight-bg)' },
      { transform: 'scale(1)', backgroundColor: 'var(--color-highlight-bg)', offset: 0.4 },
      {},
    ], { at: 120, d: 680, ease: SOFT });
    play.move(row, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { d: 1200, fill: 'both', pseudo: '::before' });
  }, { slower: LOG_PACE });
}
