import { useId } from 'react';

// The loaded end of a bar from the side, the first plate on nearest the collar (Nate, 2026-12-27:
// charcoal plates, each with one thin peach stripe). Every plate carries its number, so nothing repeats
// it, and no clip is drawn: it read as one more small plate.
//
// 55 to 10 lb (25 to 5 kg) are one height and get thinner, as bumper plates are; only the smallest two and
// the change plates are small. The widths are real ones in proportion, squeezed together when the bar is full and never so far
// that a number stops being readable. Drawing only: the colors are tokens in index.css (.plate-bar).
const WIDTH = 342;
const HEIGHT = 186;
const MIDDLE = 92;
const TALL = 168;

// How thick each is beside a 45 lb plate or a 20 kg one, and how tall the small ones are.
const SHAPES = {
  lb: {
    55: [1.15], 45: [1], 35: [0.85], 25: [0.62], 10: [0.36], 5: [0.3, 78], 2.5: [0.3, 60],
    1.25: [0.3, 50], 1: [0.3, 46], 0.75: [0.3, 42], 0.5: [0.3, 38], 0.25: [0.3, 34],
  },
  kg: {
    25: [1.1], 20: [1], 15: [0.81], 10: [0.55], 5: [0.36], 2.5: [0.3, 78], 1.25: [0.3, 60],
    1: [0.3, 50], 0.75: [0.3, 44], 0.5: [0.3, 38], 0.25: [0.3, 34],
  },
};
const COLLAR_X = 34;
const FIRST_PLATE_X = 44;
const BAR_END = 26;
const FULL_THICKNESS = 84;
const SMALLEST_NUMBER = 13.5;

const stripeOf = (width) => (width < 30 ? 3.5 : 5);
// A number's width in ems, close enough to size it by.
const ems = (plate) => [...String(plate)].reduce((sum, c) => sum + (c === '.' ? 0.3 : 0.62), 0);

function layout(plates, unit) {
  const gap = plates.length > 6 ? 3 : 4;
  const gaps = gap * plates.length;
  const least = plates.map((p) => (SHAPES[unit][p][1] ? Math.max(ems(2.5), ems(p)) : ems(p)) * SMALLEST_NUMBER + 13);
  const widthsAt = (full) => plates.map((p, i) => Math.max(least[i], full * SHAPES[unit][p][0]));
  const total = (widths) => widths.reduce((sum, w) => sum + w, 0);
  const room = WIDTH - FIRST_PLATE_X - BAR_END - 4 - gaps;
  let full = FULL_THICKNESS;
  while (full > 10 && total(widthsAt(full)) > room) full -= 0.5;

  const widths = widthsAt(full);
  // More plates than the bar has room for at a readable size: the whole drawing gets smaller instead.
  const wide = Math.max(WIDTH, FIRST_PLATE_X + total(widths) + gaps + BAR_END + 4);
  const shift = Math.max(0, (wide - total(widths) - gaps - 30) / 2 - FIRST_PLATE_X + 8);
  let x = FIRST_PLATE_X + shift;
  const drawn = plates.map((plate, i) => {
    const width = widths[i];
    const small = SHAPES[unit][plate][1];
    const at = x;
    x += width + gap;
    return { plate, x: at, width, height: small ?? TALL, size: Math.min(small ? 17 : 28, (width - stripeOf(width) - 8) / ems(plate)) };
  });
  return { drawn, shift, wide, end: Math.min(wide, (drawn.length ? x : FIRST_PLATE_X + shift + 90) + BAR_END) };
}

export default function PlateBar({ plates, unit }) {
  const id = useId();
  const { drawn, shift, wide, end } = layout(plates, unit);
  const units = unit === 'kg' ? 'kilos' : 'pounds';
  return (
    <svg
      className="plate-bar"
      viewBox={`0 0 ${wide} ${HEIGHT}`}
      role="img"
      aria-label={plates.length ? `On each side, from the inside out: ${plates.join(', ')} ${units}` : 'No plates'}
    >
      <defs>
        <linearGradient id={`${id}steel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="plate-bar-steel-1" />
          <stop offset="0.3" className="plate-bar-steel-2" />
          <stop offset="1" className="plate-bar-steel-3" />
        </linearGradient>
        <linearGradient id={`${id}plate`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="plate-bar-plate-1" />
          <stop offset="0.16" className="plate-bar-plate-2" />
          <stop offset="0.5" className="plate-bar-plate-3" />
          <stop offset="1" className="plate-bar-plate-4" />
        </linearGradient>
        <clipPath id={`${id}end`}>
          <rect width={end} height={HEIGHT} rx="4" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}end)`}>
        <rect y={MIDDLE - 5} width={COLLAR_X + 2 + shift} height="10" fill={`url(#${id}steel)`} />
        <rect x={COLLAR_X + 5 + shift} y={MIDDLE - 11} width={wide} height="22" fill={`url(#${id}steel)`} />
        <rect x={COLLAR_X + shift} y={MIDDLE - 15} width="6" height="30" rx="2" fill={`url(#${id}steel)`} />
        {drawn.map(({ plate, x, width, height, size }, i) => {
          const y = MIDDLE - height / 2;
          const round = Math.min(8, width * 0.24);
          const stripe = stripeOf(width);
          return (
            <g key={i} className="plate-bar-one" style={{ '--plate-order': i }}>
              <rect x={x + 1} y={y + 4} width={width} height={height} rx={round} className="plate-bar-shadow" />
              <rect x={x} y={y} width={width} height={height} rx={round} fill={`url(#${id}plate)`} />
              <rect x={x + 0.6} y={y + 0.6} width={width - 1.2} height={height - 1.2} rx={round - 0.6} className="plate-bar-edge" />
              <rect x={x + width - stripe - 1.8} y={y + 3} width={stripe} height={height - 6} rx={stripe / 2} className="plate-bar-stripe" />
              <text x={x + (width - stripe - 1) / 2} y={MIDDLE + size * 0.36} fontSize={size} className="plate-bar-number">
                {plate}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
