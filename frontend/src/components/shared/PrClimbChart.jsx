import { formatShortDay } from '../../utils/datetime';

// "Your climb" on the New PR card: the bests so far as one rising line, ending on today's in full. Not a
// Trends chart: no axis, no tooltip, nothing to tap. Points are spaced evenly, one per workout that raised
// the best, because the steps are the story and a long break would squash them into a corner.
const W = 292;
const H = 168;
const LEFT = 10;
const RIGHT = 24;
const TOP = 34;
const BASE = H - 26;
// Past this many, dots on every point run together: the line carries it, with a dot at each end.
const MOST_DOTS = 14;

export default function PrClimbChart({ climb }) {
  const { points, past } = climb;
  const last = points.length - 1;
  const values = points.map((p) => p.value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const x = (i) => LEFT + (i * (W - LEFT - RIGHT)) / last;
  const y = (i) => BASE - 8 - ((values[i] - low) / span) * (BASE - 8 - TOP);
  const line = points.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(i).toFixed(1)}`).join('');
  // The first label sits above whatever the line reaches over its own width, so a steep start doesn't run
  // through the number.
  const labelEnd = x(0) + points[0].bare.length * 8;
  const heightAt = (px) => {
    const i = Math.min(last - 1, Math.floor((px - x(0)) / (x(1) - x(0))));
    return y(i) + ((px - x(i)) / (x(i + 1) - x(i))) * (y(i + 1) - y(i));
  };
  const from = formatShortDay(points[0].startedAt);
  const until = past ? formatShortDay(points[last].startedAt) : 'Today';

  return (
    <svg
      className="pr-climb"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`From ${points[0].label} on ${from} to ${points[last].label} ${past ? `on ${until}` : 'today'}`}
    >
      <defs>
        <linearGradient id="pr-climb-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--brand-card-highlight)" stopOpacity="0.3" />
          <stop offset="1" stopColor="var(--brand-card-highlight)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L${x(last)} ${BASE}L${x(0)} ${BASE}Z`} fill="url(#pr-climb-fill)" />
      <line x1="0" x2={W} y1={BASE} y2={BASE} stroke="var(--brand-card-rule)" />
      <path className="pr-climb-line" d={line} />
      {points.slice(0, -1).map((p, i) =>
        i === 0 || points.length <= MOST_DOTS ? <circle key={i} className="pr-climb-dot" cx={x(i)} cy={y(i)} r="3.5" /> : null,
      )}
      <circle className="pr-climb-halo" cx={x(last)} cy={y(last)} r="13" />
      <circle className="pr-climb-now" cx={x(last)} cy={y(last)} r="7" />
      <text className="pr-climb-to" x={W} y={y(last) - 20} textAnchor="end">{points[last].bare}</text>
      <text className="pr-climb-from" x={x(0) - 6} y={Math.min(y(0) - 13, heightAt(labelEnd) - 6)}>{points[0].bare}</text>
      <text className="pr-climb-date" x="0" y={H - 6}>{from}</text>
      <text className="pr-climb-date" x={W} y={H - 6} textAnchor="end">{until}</text>
    </svg>
  );
}
