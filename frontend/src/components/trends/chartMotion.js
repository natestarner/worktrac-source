import { OUT, SOFT, countIn, easeInOut, node, swell } from '../../lib/motion';

// The charts on Trends draw themselves in once, when their page opens (docs/architecture/motion.md). Choosing another
// measure or period afterwards keeps the quick fade it had: by then the chart is being read, not met.

export const CHART_PACE = 1.3;

const START = 160;
const DRAW = 720;

// How far along the line is, 0 to 1, at `share` of its time; and when it reaches a place along it.
const along = (share) => 1 - (1 - share) ** 2.4;
const reaches = (place) => 1 - (1 - Math.min(1, place)) ** (1 / 2.4);
const CURTAIN = Array.from({ length: 13 }, (_, i) => ({ offset: i / 12, clipPath: `inset(-10% ${102 - 104 * along(i / 12)}% -10% -2%)`, easing: 'linear' }));

// An exercise's line, or body weight's: it runs across to today, each new record popping as it passes, while the
// number above counts from the first workout in view.
export function drawLine(play, card, from) {
  const plot = card.querySelector('.exercise-line-plot');
  const figure = card.querySelector('.trends-figure:not([aria-hidden])');
  const line = plot?.querySelector(':scope > svg');
  if (!line) return;
  play.move(line, CURTAIN, { at: START, d: DRAW, ease: 'linear' });
  const dots = [...plot.querySelectorAll('.exercise-dot')];
  dots.forEach((dot, i) => {
    const at = START + DRAW * reaches(parseFloat(dot.style.left) / 100);
    const last = i === dots.length - 1;
    const peak = last ? 1.7 : dot.dataset.record ? 1.35 : 1;
    play.move(dot, [{ transform: 'scale(0)' }, { transform: `scale(${peak})`, offset: 0.6 }, { transform: 'none' }], { at: at - 20, d: last ? 420 : 260, ease: 'ease-out' });
    if (!last) return;
    const halo = node(`exercise-halo${dot.dataset.record ? ' is-record' : ''}`, { left: dot.style.left, top: dot.style.top });
    play.add(plot, halo);
    play.move(halo, [{ transform: 'scale(.4)', opacity: 0.55 }, { transform: 'scale(2.2)', opacity: 0 }], { at, d: 520, fill: 'forwards' });
  });
  play.move(plot.querySelector('.exercise-line-cursor'), [{ transform: 'scaleY(0)' }, { transform: 'none' }], { at: START + DRAW - 40, d: 260 });
  countIn(play, figure, { at: START, d: DRAW, from, ease: easeInOut });
  swell(play, figure, START + DRAW, 1.045, 320);
}

// The weeks grow from the ground one after another, and the total above counts with them. Small counts are blocks,
// and arrive as blocks.
export function growBars(play, card) {
  const bars = [...card.querySelectorAll('.activity-bar:not([aria-hidden])')];
  if (bars.length === 0) return;
  const each = Math.min(34, 420 / bars.length);
  bars.forEach((bar, i) => {
    const at = 140 + i * each;
    const last = i === bars.length - 1;
    play.move(bar.querySelector('.activity-bar-fill'), [{ transform: 'scaleY(0)' }, { transform: 'none' }], { at, d: 420, ease: last ? SOFT : OUT });
    bar.querySelectorAll('.activity-bar-marks i').forEach((block, n) =>
      play.move(block, [{ transform: 'scale(0)' }, { transform: 'none' }], { at: at + n * 60, d: 260, ease: SOFT }));
  });
  const figure = card.querySelector('.trends-figure');
  const d = each * (bars.length - 1) + 380;
  countIn(play, figure, { at: 140, d, ease: easeInOut });
  swell(play, figure, 140 + d, 1.045, 320);
}
