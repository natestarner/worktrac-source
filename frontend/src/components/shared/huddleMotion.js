import { boxIn, node } from '../../lib/motion';

// The Huddle mark coming together: its four circles come straight in to their places (docs/architecture/motion.md).
//
// A first drawing of it felt jerky on an iPhone (Nate, 2026-12-30), and Nate doesn't want it to turn. Two things keep
// it smooth. Each circle follows
// ONE curve from its first frame to its last, worked out here, where a chain of eased pieces stopped at every joint. And
// they are plain round elements, drawn at their largest and only ever moved and shrunk: Safari repaints an SVG's own
// circles on every frame.

const FRAMES = 48;
const glide = (t) => 1 - (1 - t ** 1.5) ** 3.4;

// Plays over `mark` (a HuddleMark), whose parent must be positioned, and gives back when it has landed. `spread` is how
// far out the circles start, in their own distances; `size` how large.
export function huddleIn(play, mark, { at = 60, spread = 2.4, size = 1.6, d = 860, gap = 35 } = {}) {
  const host = mark.parentElement;
  // A card still popping in is measured at its full size.
  const shrunk = host.getBoundingClientRect().width / host.offsetWidth || 1;
  const middle = boxIn(mark, host);
  const circles = [...mark.querySelectorAll('circle')];
  circles.forEach((circle, i) => {
    const b = boxIn(circle, host);
    const [x, y] = [(b.cx - middle.cx) / shrunk, (b.cy - middle.cy) / shrunk];
    const r = Number(circle.getAttribute('r')) * (middle.w / shrunk / mark.viewBox.baseVal.width);
    const wide = 2 * r * size;
    const outlined = circle.getAttribute('stroke');
    const dot = play.add(host, node('huddle-dot', {
      left: `${b.cx / shrunk - wide / 2}px`, top: `${b.cy / shrunk - wide / 2}px`, width: `${wide}px`, height: `${wide}px`,
      background: circle.getAttribute('fill'),
      boxShadow: outlined ? `inset 0 0 0 ${size}px ${outlined}` : '',
    }));
    const frames = Array.from({ length: FRAMES + 1 }, (_, k) => {
      const t = k / FRAMES;
      const q = glide(t);
      const out = (spread - 1) * (1 - q);
      return {
        opacity: Math.min(1, t / 0.22),
        transform: `translate(${(x * out).toFixed(2)}px,${(y * out).toFixed(2)}px) scale(${(1 + (1 / size - 1) * q).toFixed(4)})`,
      };
    });
    play.move(dot, frames, { at: at + i * gap, d, ease: 'linear', fill: 'both' });
  });
  const landed = at + (circles.length - 1) * gap + d;
  // The real mark underneath takes over where they landed.
  mark.style.visibility = 'hidden';
  const show = () => { mark.style.visibility = ''; };
  play.when(landed + 20, () => {
    show();
    host.querySelectorAll('.huddle-dot').forEach((dot) => dot.remove());
  });
  play.undo(show);
  return landed;
}

export const FIRST_SET_PACE = 1.25;

// A person's first set ever: the small mark comes together, and the set they logged settles in under it.
export function firstSetIn(play, card) {
  const badge = card.querySelector('.celebration-mark');
  const settled = { opacity: 1, transform: 'none' };
  const calm = 'cubic-bezier(.2,.7,.2,1)';
  play.move(card, [{ opacity: 0, transform: 'translateY(18px)' }, settled], { d: 380, ease: calm });
  const landed = huddleIn(play, badge.querySelector('svg'));
  const glow = play.add(badge, node('huddle-glow'));
  play.move(glow, [{ opacity: 0, transform: 'scale(.45)' }, { opacity: 1, transform: 'scale(.9)', offset: 0.3 }, { opacity: 0, transform: 'scale(1.15)' }], { at: landed - 330, d: 1100, fill: 'both' });
  play.move(card.querySelector('.celebration-value'), [{ opacity: 0, transform: 'scale(.92)' }, settled], { at: 260, d: 420, ease: calm });
  card.querySelectorAll('.celebration-note').forEach((note, i) => {
    play.from(note, { opacity: 0, transform: 'translateY(8px)' }, { at: 380 + i * 100, d: 320 });
  });
}
