import { useState } from 'react';
import useSelectOnFocus from '../../hooks/useSelectOnFocus';
import Input from '../shared/Input';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { refusedReason, textAfter, typedNumber } from '../../utils/typedNumber';

// The typed number field of the routine builder's targets, shared with the routine review's sheet
// (the review hand-off: "the sheet uses the builder's typed fields (TargetField), not - and + buttons").
// It keeps its own text while typing and commits a number, or null for an empty field. A keystroke it
// cannot use (a letter, a minus, a point in reps) is not taken, and says why under the field
// (utils/typedNumber.js, as on Log). A target of -99 used to stay in the box and be dropped on Done.
//
// `allowZero`: the review's 0 reps is a real 0 (a failed set), where a target of 0 reps means nothing.
//
// A decimal field is always a weight, and stops at FIELD_LIMITS.maxWeight: a keystroke that would go
// past it is not taken, and "Up to 9,999.99" shows. A 99999 target used to save
// as "Couldn't save that routine." with no reason, and a review weight over it would have been a set
// the server refused (Duet, 2026-12-18).
function parseTarget(text, allowZero) {
  const value = typedNumber(text);
  if (value == null) return null;
  return value === 0 && !allowZero ? undefined : value;
}

export default function TargetField({
  ariaLabel,
  value,
  decimal = false,
  allowZero = false,
  placeholder,
  invalid = false,
  id,
  onCommit,
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [note, setNote] = useState(null);
  const selectOnFocus = useSelectOnFocus();
  // Follow the value when it changes from elsewhere (a discard, a reload of the routine, the review's
  // "every round" weight), adjusted during render rather than in an effect (React's "storing
  // information from previous renders").
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (parseTarget(text, allowZero || decimal) !== (value ?? null)) setText(value == null ? '' : String(value));
  }
  // Why the box can't hold `next`, or null.
  const refused = (next) => {
    const reason = refusedReason(next, { whole: !decimal });
    if (reason) return reason;
    return decimal && typedNumber(next) > FIELD_LIMITS.maxWeight ? `Up to ${FIELD_LIMITS.maxWeight.toLocaleString('en-US')}` : null;
  };
  const input = (
    <Input
      id={id}
      value={text}
      inputMode={decimal ? 'decimal' : 'numeric'}
      aria-label={ariaLabel}
      placeholder={placeholder}
      autoComplete="off"
      invalid={invalid}
      {...selectOnFocus}
      onBeforeInput={(e) => {
        const reason = refused(textAfter(e));
        if (reason) e.preventDefault();
        setNote(reason);
      }}
      onBlur={() => {
        setNote(null);
        // A 0 no target can be was never committed: show what is kept.
        if (parseTarget(text, allowZero || decimal) !== (value ?? null)) setText(value == null ? '' : String(value));
      }}
      onChange={(e) => {
        // Also what beforeinput doesn't see (a paste, some keyboards).
        const reason = refused(e.target.value);
        setNote(reason);
        if (reason) return;
        setText(e.target.value);
        const parsed = parseTarget(e.target.value, allowZero || decimal);
        if (parsed !== undefined && parsed !== (value ?? null)) onCommit(parsed);
      }}
    />
  );
  return (
    <>
      {input}
      {note && (
        <span className="routine-step-target-note" role="status">
          {note}
        </span>
      )}
    </>
  );
}
