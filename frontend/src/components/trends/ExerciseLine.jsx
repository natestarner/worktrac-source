import { useRef } from 'react';
import { formatDay } from '../../utils/dateRange';
import { IconNote } from '../shared/icons';
import { sayText, valueAxis } from './exerciseChart';

// One exercise over time: a dot per workout, read by tapping or sliding anywhere on it. Plain DOM and one path, like
// ActivityBars, so it needs no chart library and its behavior is tested in jsdom.
//
// Dots are spaced evenly, not by date (the "?" says so): a break would otherwise crush the workouts either side of it.
// `byDate` spaces them by date instead: a body weight is about the time that passed, not about the weigh-ins.
//
// A workout with a note has a small mark on the floor of the chart, and the note itself is read under the chart once
// that workout is picked. When marks would touch, they shrink to dots, and are thinned.

// Percent of the plot's width kept clear at each side, so the end dots are whole.
const INSET = 2.5;
const LONE = 50;
const DENSE = 16;
const MARK_ROOM = 10; // an icon needs a tenth of the width to itself
const DOT_ROOM = 3;

function noteMarks(points, x) {
  const noted = points.flatMap((point, i) => (point.note ? [i] : []));
  const tight = noted.some((i, n) => n > 0 && x(i) - x(noted[n - 1]) < MARK_ROOM);
  if (!tight) return new Map(noted.map((i) => [i, 'icon']));
  const marks = new Map();
  let last = -Infinity;
  for (const i of noted) {
    if (x(i) - last < DOT_ROOM) continue;
    marks.set(i, 'dot');
    last = x(i);
  }
  return marks;
}

// Where each date is between the first and the last, 0 to 1.
function datePlaces(points) {
  const times = points.map((p) => Date.parse(p.date));
  const [first] = times;
  return times.map((time) => (time - first) / (times[times.length - 1] - first));
}

export default function ExerciseLine({ points, view, picked, onPick, byDate = false, label = 'Workout on the chart' }) {
  const plotRef = useRef(null);
  const last = points.length - 1;
  const { bottom, top, ticks } = valueAxis(points.map((p) => p.value), view);
  const along = byDate ? datePlaces(points) : points.map((_, i) => i / last);
  const x = (i) => (last === 0 ? LONE : INSET + along[i] * (100 - 2 * INSET));
  const y = (value) => {
    const up = (value - bottom) / (top - bottom);
    return (view.lowIsBetter ? up : 1 - up) * 100;
  };
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.value)}`).join('');
  const dense = points.length > DENSE;
  const marks = noteMarks(points, x);
  if (points[picked].note) marks.set(picked, 'icon');
  // By date, the middle one can sit right beside an end, so only the ends are named.
  const dated = [...new Set(last === 0 ? [0] : byDate ? [0, last] : [0, Math.round(last / 2), last])];
  // Years only where a month could be either of two: over New Year, two weeks read "Dec 2026, Jan 2027, Jan 2027".
  const manyYears = Date.parse(points[last].date) - Date.parse(points[0].date) > 300 * 86_400_000;

  function pickNearest(event) {
    const { left, width } = plotRef.current.getBoundingClientRect();
    if (!width) return;
    const at = ((event.clientX - left) / width) * 100;
    onPick(points.reduce((near, _, i) => (Math.abs(x(i) - at) < Math.abs(x(near) - at) ? i : near), 0));
  }

  function move(event) {
    const to = { ArrowLeft: picked - 1, ArrowDown: picked - 1, ArrowRight: picked + 1, ArrowUp: picked + 1, Home: 0, End: last }[event.key];
    if (to == null) return;
    event.preventDefault();
    onPick(Math.min(last, Math.max(0, to)));
  }

  return (
    <div className="exercise-line">
      {ticks.map((tick) => (
        <div key={tick} className="exercise-line-grid" style={{ top: `${y(tick)}%` }}>
          <span>{view.tick(tick)}</span>
        </div>
      ))}
      {/* One value picked along a line is what a slider is, to a keyboard and a screen reader. */}
      <div
        ref={plotRef}
        className="exercise-line-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={picked + 1}
        aria-valuetext={`${formatDay(points[picked].date)}: ${sayText(view, points[picked].value)}${points[picked].isPr ? ', new record' : ''}`}
        onKeyDown={move}
        onPointerDown={pickNearest}
        onPointerMove={(event) => event.buttons > 0 && pickNearest(event)}
      >
        <span className="exercise-line-cursor" style={{ left: `${x(picked)}%` }} />
        {last > 0 && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path className="exercise-line-area" d={`${line}L${x(last)} 100L${x(0)} 100Z`} />
            <path className="exercise-line-stroke" d={line} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {points.map(
          (p, i) =>
            (!dense || p.isPr || i === picked) && (
              <span
                key={p.sessionId}
                data-testid="exercise-dot"
                data-record={p.isPr || undefined}
                className={['exercise-dot', p.isPr && 'is-record', i === picked && 'is-picked', dense && 'is-small']
                  .filter(Boolean)
                  .join(' ')}
                style={{ left: `${x(i)}%`, top: `${y(p.value)}%` }}
              />
            ),
        )}
        {[...marks].map(([i, mark]) => (
          <span
            key={points[i].sessionId}
            data-testid="note-mark"
            className={`note-mark${mark === 'dot' ? ' note-mark--dot' : ''}${i === picked ? ' is-picked' : ''}`}
            style={{ left: `${x(i)}%` }}
          >
            {mark === 'icon' && <IconNote size={13} />}
          </span>
        ))}
      </div>
      <div className="exercise-line-dates" aria-hidden="true">
        {dated.map((i) => (
          <span key={i} className={last === 0 ? undefined : { 0: 'is-first', [last]: 'is-last' }[i]} style={{ left: `${x(i)}%` }}>
            {formatDay(points[i].date, manyYears ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' })}
          </span>
        ))}
      </div>
    </div>
  );
}
