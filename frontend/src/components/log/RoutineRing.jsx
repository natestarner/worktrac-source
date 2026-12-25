import { IconCheck } from '../shared/icons';

// How much of a self-paced routine is done, one arc per exercise, on the Finish panel: an exercise
// passed over stays gray, so a skip reads as a skip. Everything done, the count becomes a check.
//
// `justDone` is the step a set was just logged for (RoutineRunCard): its arc draws itself in, and
// the check after it. Decoration, like the picture it replaces: the panel's button carries the words.
export default function RoutineRing({ done, justDone = null }) {
  const total = done.length;
  const count = done.filter(Boolean).length;
  const complete = count === total;
  // Past this many the gaps leave more space than arc, so it becomes one smooth ring of how many.
  const arcs =
    total > MAX_ARCS || total === 1
      ? [
          { key: 'track', from: 0, to: 1, state: 'track' },
          ...(count > 0 ? [{ key: 'done', from: 0, to: count / total, state: 'done' }] : []),
        ]
      : done.map((isDone, k) => ({
          key: k,
          from: k / total + GAP / 2,
          to: (k + 1) / total - GAP / 2,
          state: isDone ? (k === justDone ? 'just-done' : 'done') : 'track',
        }));

  return (
    <span className="routine-ring" aria-hidden="true">
      <svg viewBox="0 0 108 108" fill="none">
        <defs>
          <linearGradient id="routine-ring-fill" x1="20" y1="4" x2="88" y2="104" gradientUnits="userSpaceOnUse">
            <stop className="routine-ring-stop-1" />
            <stop offset="1" className="routine-ring-stop-2" />
          </linearGradient>
        </defs>
        {arcs.map((arc) => (
          <path
            key={`${arc.key}-${arc.state === 'track' ? 'track' : 'done'}`}
            className={`routine-ring-arc routine-ring-arc--${arc.state}`}
            d={arcPath(arc.from, arc.to)}
            pathLength="1"
          />
        ))}
      </svg>
      <span className="routine-ring-center">
        {complete ? (
          <span className={justDone != null ? 'routine-ring-check routine-ring-check--new' : 'routine-ring-check'}>
            <IconCheck size={42} />
          </span>
        ) : (
          `${count}/${total}`
        )}
      </span>
    </span>
  );
}

const MAX_ARCS = 16;
const GAP = 0.048; // of the whole ring, between two rounded arc ends
const R = 46;
const C = 54;

function point(turn) {
  const a = turn * Math.PI * 2;
  return `${(C + R * Math.sin(a)).toFixed(2)} ${(C - R * Math.cos(a)).toFixed(2)}`;
}

// Clockwise from the top. In halves, since one SVG arc cannot be a full circle.
function arcPath(from, to) {
  const mid = (from + to) / 2;
  return `M${point(from)}A${R} ${R} 0 0 1 ${point(mid)}A${R} ${R} 0 0 1 ${point(to)}`;
}
