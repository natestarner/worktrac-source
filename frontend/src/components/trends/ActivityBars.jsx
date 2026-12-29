import { useRef } from 'react';
import { formatDay } from '../../utils/dateRange';
import { roundAxis } from './roundAxis';
import { chartValue, metricReading, metricValue } from './weeklyMetrics';

// The bars at the top of Trends: one a week, or one a month over a long "All". Plain DOM, like the calendar, so
// it can be tested for real and needs no chart library.
//
// The weeks are ONE strip, and the period is how much of it is in view, so choosing 4 weeks slides and zooms it
// rather than swapping one chart for another: that is what makes the control visibly do something.
//
// A dashed line marks what an average week of the period before came to. The sentence above it carries its key.
//
// `marks` draws small counts as that many blocks, with no axis: a routine done twice in a week is two of them.

export const barName = (bar, monthly) =>
  monthly ? formatDay(bar.from, { month: 'long', year: 'numeric' }) : `Week of ${formatDay(bar.from)}`;

const tickText = (tick) => {
  if (tick >= 1e6) return `${tick / 1e6}M`;
  return tick >= 1000 ? `${tick / 1000}k` : String(tick);
};

export default function ActivityBars({ period, spec, unit, picked, onPick, marks = false }) {
  const barsRef = useRef(null);
  const { bars, barsInView: count, monthly } = period;
  const hidden = bars.length - count;
  const inView = bars.slice(hidden);
  const axis = roundAxis(Math.max(0, ...inView.map((bar) => chartValue(spec, bar, unit))));
  const height = (value) => `calc((100% - var(--bar-dates)) * ${Math.min(1, value / axis.top)})`;
  const width = 100 / count;
  // A date under every bar while they fit, then three or four spread along it, and always the last. Months name their
  // year, and a fourth of those touches the last on a small phone.
  const every = count <= 6 ? 1 : monthly ? Math.floor(count / 2) : Math.ceil(count / 4);
  const isDated = (i) => i === count - 1 || (i % every === 0 && count - 1 - i >= every * 0.7);
  const latest = bars[bars.length - 1].from;
  const usual = !marks && metricValue(spec, period.before) > 0 ? chartValue(spec, period.before, unit) / period.weeksBefore : null;
  const rows = Math.max(1, ...inView.map((bar) => metricValue(spec, bar)));

  // One Tab stop for the chart, with the arrow keys moving between bars, as on the calendar.
  function move(event) {
    const at = bars.findIndex((bar) => bar.from === (picked ?? latest));
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: hidden, End: bars.length - 1 }[event.key];
    if (to == null) return;
    event.preventDefault();
    const next = Math.min(bars.length - 1, Math.max(hidden, to));
    onPick(bars[next].from);
    barsRef.current?.children[next]?.focus();
  }

  return (
    <div className={`activity-plot${marks ? ' is-marks' : ''}`} style={marks ? { '--rows': rows } : undefined}>
      {(marks ? [] : axis.ticks)
        .filter((tick) => tick > 0)
        .map((tick) => (
          <div key={tick} className="activity-grid" style={{ '--at': tick / axis.top }}>
            <span>
              {tickText(tick)}
              {spec.unit && tick === axis.top ? ` ${spec.unit}` : ''}
            </span>
          </div>
        ))}
      {usual != null && (
        <div className="activity-before" data-testid="activity-before" style={{ '--at': Math.min(1, usual / axis.top) }} />
      )}
      <div
        ref={barsRef}
        className="activity-strip"
        key={monthly ? 'months' : 'weeks'}
        role="group"
        aria-label={`${monthly ? 'Months' : 'Weeks'}. Use the arrow keys to move between them.`}
        onKeyDown={move}
      >
        {bars.map((bar, i) => {
          const at = i - hidden;
          const last = i === bars.length - 1;
          return (
            <button
              key={bar.from}
              type="button"
              className={`activity-bar${last ? ' is-now' : ''}${bar.from === picked ? ' is-picked' : ''}`}
              style={{ left: `${at * width}%`, width: `${width}%` }}
              aria-hidden={at < 0 || undefined}
              tabIndex={bar.from === (picked ?? latest) ? 0 : -1}
              aria-pressed={bar.from === picked}
              aria-label={`${barName(bar, monthly)}: ${metricReading(spec, metricValue(spec, bar), unit)}`}
              onClick={() => onPick(bar.from)}
            >
              {marks ? (
                <span className="activity-bar-marks">
                  {Array.from({ length: metricValue(spec, bar) }, (_, n) => (
                    <i key={n} />
                  ))}
                </span>
              ) : (
                <span className="activity-bar-fill" style={{ height: height(chartValue(spec, bar, unit)) }} />
              )}
              {at >= 0 && isDated(at) && (
                <span className={`activity-bar-date${last ? ' is-last' : at === 0 ? ' is-first' : ''}`}>
                  {monthly ? formatDay(bar.from, { month: 'short', year: 'numeric' }) : formatDay(bar.from, { month: 'short', day: 'numeric' })}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
