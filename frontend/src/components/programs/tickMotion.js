import { SOFT, countIn, swell } from '../../lib/motion';

// The workout just done ticks itself off when its program's page opens (docs/architecture/motion.md): the ring fills
// into a tick, the bar moves on by one, and a ripple runs down the week's ticks. Once for each workout, for as long
// as the app stays open.

export const TICK_PACE = 1.3;

const FRESH_MS = 12 * 60 * 60 * 1000;
const ticked = new Set();

// The latest workout done in this week, if that was in the last hours and its tick hasn't been shown yet.
export function freshlyDone(week, now = Date.now()) {
  const slot = week.slots
    .filter((s) => s.state === 'done')
    .sort((a, b) => Date.parse(b.entry.happenedAt) - Date.parse(a.entry.happenedAt))[0];
  if (!slot || ticked.has(slot.entry.key)) return null;
  const age = now - Date.parse(slot.entry.happenedAt);
  return age >= 0 && age < FRESH_MS ? slot : null;
}

export function tickOff(play, mark, key) {
  const page = mark.closest('.routine-page');
  const bar = page.querySelector('.program-bar');
  const at = 260;
  play.when(0, () => ticked.add(key));

  const ring = { backgroundColor: 'transparent', borderColor: 'var(--color-accent)' };
  play.move(mark, [{ transform: 'none', ...ring }, { transform: 'scale(.8)', ...ring, offset: 0.35 }, { transform: 'scale(1.18)', offset: 0.7 }, { transform: 'none' }], { at: at - 80, d: 420, ease: 'ease-out' });
  play.move(mark.querySelector('svg'), [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], { at: at + 80, d: 260 });

  const done = Number(bar?.getAttribute('aria-valuenow'));
  const total = Number(bar?.getAttribute('aria-valuemax'));
  if (done > 0 && total > 0) {
    const width = (n) => ({ width: `${(n / total) * 100}%` });
    play.move(bar.firstElementChild, [width(done - 1), width(done)], { at: at + 160, d: 460, ease: SOFT });
    countIn(play, page.querySelector('.routine-page-meta'), { at: at + 200, d: 60, from: done - 1 });
  }
  mark.closest('.program-list').querySelectorAll('.program-mark--done').forEach((tick, i) => swell(play, tick, at + 340 + i * 90, 1.22, 280));
}
