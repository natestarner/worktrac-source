import { partLabel } from './playText';

// The named-parts bar: one segment per part, each as wide as its steps (never narrower than its
// label), filled by steps done plus the share of the one under way. One part: one bar, no label.
// The player draws it; the mini player draws it as one thin unlabeled line along its top edge
// (`labels={false}`, Duet loop 4: the part names stay in the player).
//
// Several circuits have names of their own, and take the width their steps do. The names show only when they all
// fit a phone: a cut "Low..." says nothing, and the line at the top already names the circuit under way.
const NAMES_FIT = 40;
const MAX_NAMED = 4;
// So the shortest circuit is still a bar, not a dot.
const LEAST_SHARE = 4;

export default function PartsBar({ view, small = false, labels = true }) {
  const { parts } = view;
  const circuits = parts.filter((p) => p.circuit).length > 1 && parts.some((p) => p.circuit?.count > 1);
  const names = parts.map((part) => partLabel(part, view));
  const fits = parts.length <= MAX_NAMED && names.join('').length <= NAMES_FIT;
  const labelled = labels && parts.length > 1 && (!circuits || fits);
  const column = (part) => {
    if (!circuits) return `minmax(${labelled ? 'max-content' : '0'}, ${part.segmentCount}fr)`;
    return `minmax(${labelled && !part.circuit ? 'max-content' : '0'}, ${part.segmentCount + LEAST_SHARE}fr)`;
  };
  return (
    <span
      className={`parts-bar${small ? ' parts-bar--small' : ''}`}
      style={{ gridTemplateColumns: parts.map(column).join(' ') }}
      aria-hidden="true"
    >
      {parts.map((part, i) => (
        <span key={part.key} className={`parts-bar-part${i === view.partIndex ? ' parts-bar-part--current' : ''}`}>
          <span className="parts-bar-track">
            <span className="parts-bar-fill" style={{ width: `${part.fill * 100}%` }} />
          </span>
          {labelled && <span className={`parts-bar-label${circuits ? ' parts-bar-label--cut' : ''}`}>{names[i]}</span>}
        </span>
      ))}
    </span>
  );
}
