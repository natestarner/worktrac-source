import { useState } from 'react';
import Input from '../shared/Input';

// The typed number field of the routine builder's targets, shared with the routine review's sheet
// (the review hand-off: "the sheet uses the builder's typed fields (TargetField), not - and + buttons").
// It keeps its own text while typing and commits a number, or null for an empty field; anything it
// cannot read (a stray letter, a second dot) is held on screen and never committed.
//
// `allowZero`: the review's 0 reps is a real 0 (a failed set), where a target of 0 reps means nothing.
function parseTarget(text, decimal, allowZero = false) {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (decimal ? !/^\d+(\.\d*)?$/.test(trimmed) : !/^\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  if (!decimal && !allowZero && value < 1) return undefined;
  return value;
}

export default function TargetField({
  label,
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
  // Follow the value when it changes from elsewhere (a discard, a reload of the routine, the review's
  // "every round" weight), adjusted during render rather than in an effect (React's "storing
  // information from previous renders").
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (parseTarget(text, decimal, allowZero) !== (value ?? null)) setText(value == null ? '' : String(value));
  }
  const input = (
    <Input
      id={id}
      value={text}
      inputMode={decimal ? 'decimal' : 'numeric'}
      aria-label={ariaLabel}
      placeholder={placeholder}
      maxLength={decimal ? 7 : 3}
      autoComplete="off"
      invalid={invalid}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parseTarget(e.target.value, decimal, allowZero);
        if (parsed !== undefined && parsed !== (value ?? null)) onCommit(parsed);
      }}
    />
  );
  if (!label) return input;
  return (
    <label className="routine-step-target">
      <span>{label}</span>
      {input}
    </label>
  );
}
