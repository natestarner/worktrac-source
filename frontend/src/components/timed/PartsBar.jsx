import { partLabel } from './playText';

// The named-parts bar: one segment per part, each as wide as its steps (never narrower than its
// label), filled by steps done plus the share of the one under way. One part: one bar, no label.
// The player draws it; the mini player draws it as one thin unlabeled line along its top edge
// (`labels={false}`, Duet loop 4: the part names stay in the player).
export default function PartsBar({ view, small = false, labels = true }) {
  const labelled = labels && view.parts.length > 1;
  return (
    <span
      className={`parts-bar${small ? ' parts-bar--small' : ''}`}
      style={{ gridTemplateColumns: view.parts.map((p) => `minmax(${labelled ? 'max-content' : '0'}, ${p.segmentCount}fr)`).join(' ') }}
      aria-hidden="true"
    >
      {view.parts.map((part, i) => (
        <span key={part.key} className={`parts-bar-part${i === view.partIndex ? ' parts-bar-part--current' : ''}`}>
          <span className="parts-bar-track">
            <span className="parts-bar-fill" style={{ width: `${part.fill * 100}%` }} />
          </span>
          {labelled && <span className="parts-bar-label">{partLabel(part, view)}</span>}
        </span>
      ))}
    </span>
  );
}
