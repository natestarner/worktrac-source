// The small line at the end of an exercise's row: the shape of the period, no axis, no numbers. Decoration, since
// the row says the change in words.

const WIDTH = 92;
const HEIGHT = 44;
const PAD = 5;
const MAX_POINTS = 16;

// Years of one exercise is more points than a line this small can show: the best of each stretch, both ends kept.
function thinned(series) {
  if (series.length <= MAX_POINTS) return series;
  const size = series.length / MAX_POINTS;
  return Array.from({ length: MAX_POINTS }, (_, i) => {
    if (i === 0) return series[0];
    if (i === MAX_POINTS - 1) return series[series.length - 1];
    return Math.max(...series.slice(Math.floor(i * size), Math.floor((i + 1) * size)));
  });
}

export default function Sparkline({ series }) {
  const points = thinned(series);
  const last = points.length - 1;
  const low = Math.min(...points);
  const high = Math.max(...points);
  const x = (i) => PAD + (i * (WIDTH - 2 * PAD)) / Math.max(1, last);
  const y = (n) => (high === low ? HEIGHT / 2 : PAD + ((high - n) * (HEIGHT - 2 * PAD)) / (high - low));
  const line = points.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join('');
  return (
    <svg className="sparkline" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      {last > 0 ? (
        <>
          <path className="sparkline-area" d={`${line}L${x(last)} ${HEIGHT}L${x(0)} ${HEIGHT}Z`} />
          <path className="sparkline-line" pathLength="1" d={line} />
        </>
      ) : (
        <path className="sparkline-wait" d={`M${PAD} ${HEIGHT / 2}H${WIDTH - PAD}`} />
      )}
      <circle cx={last > 0 ? x(last) : PAD + 4} cy={y(points[last])} r="4" />
    </svg>
  );
}
