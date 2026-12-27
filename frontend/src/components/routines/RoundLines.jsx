import { useId } from 'react';
import Switch from '../shared/Switch';

// A step's numbers per round, drawn once for the two sheets that ask for them: the builder's (what to
// aim for) and the review's (what was done). A switch above the numbers, then one line per round with
// its boxes in columns under one heading (Nate, Dec 25: the control "breaks up the visual flow" between
// weight and reps). Each box carries its own accessible name; the headings are only drawn.

export function RoundSwitch({ label, checked, onChange }) {
  const id = useId();
  return (
    <div className="round-switch">
      {/* The words are part of the target: a row this long invites a tap anywhere on it. */}
      <span className="round-switch-label" id={id} aria-hidden="true" onClick={() => onChange(!checked)}>
        {label}
      </span>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  );
}

export function RoundHeadings({ weight, reps = 'Reps', checks = false }) {
  return (
    <div className="round-line round-line--head" aria-hidden="true">
      {checks && <span className="round-line-check" />}
      <span className="round-line-label" />
      {weight && <span className="round-line-weight">{weight}</span>}
      {reps && <span className="round-line-reps">{reps}</span>}
    </div>
  );
}

// `check` is the review's done mark, `note` a small line under the label, `value` a saved round's text
// in place of its boxes.
export function RoundLine({ check, label, note, weight, reps, value, off = false }) {
  return (
    <div className={`round-line${off ? ' round-line--off' : ''}`} role="group" aria-label={label}>
      {check}
      <span className="round-line-label">
        {label}
        {note && <small>{note}</small>}
      </span>
      {value != null && <span className="review-saved-value">{value}</span>}
      {weight && <span className="round-line-weight">{weight}</span>}
      {reps && <span className="round-line-reps">{reps}</span>}
    </div>
  );
}
