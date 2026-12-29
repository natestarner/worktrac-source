import { useRef, useState } from 'react';
import { useHeldDuringAnyTap } from '../../hooks/useHeldDuringTap';
import useHoldRepeat from '../../hooks/useHoldRepeat';
import useSelectOnFocus from '../../hooks/useSelectOnFocus';
import { refusedReason, textAfter, typedNumber } from '../../utils/typedNumber';

// Reused by the live logging flow (large) and EditSetModal (slightly smaller).
//
// Geometry lives on the .stepper-* classes in index.css rather than inline. That isn't
// cosmetic: the landscape layout has to shrink this control to fit two of them side by
// side, and while these values were inline it could only do that with three !important
// overrides. Keep new sizing in the stylesheet.
//
// The +/- keep their text glyphs rather than becoming icons like the rest of the app.
// They render identically on every platform and inherit colour and weight, so they were
// never part of the emoji problem -- and both the e2e helpers and the unit tests select
// these buttons by that text ('-' is U+2212, not a hyphen). Adding an aria-label here
// would replace the accessible name and break them; `title` leaves it alone, because text
// content outranks title in accessible-name computation.
//
// The value itself is a real <input>, not a styled button that used to open a modal
// keypad. A custom on-screen keypad made sense for one reason only: computePrefillDraft
// seeds this field with a carried-forward value, and a plain input puts the caret at the
// end of it, so typing a replacement APPENDED ("tap 135, type 225" produced 135225)
// instead of replacing it. Selecting the text on focus solves the same problem the
// platform's own way -- the first keystroke replaces a selection exactly like it does in
// any other text field -- so mobile keeps its native numeric keyboard and desktop never
// sees an unrequested overlay.
// `displayValue` is an optional pre-formatted string -- the Time stepper passes m:ss through it.
// It is what the field shows BOTH focused and unfocused, so the value never changes shape under
// you: you read "1:00", tap it, and get "1:00" selected, ready to be replaced or edited.
//
// `parse` is its inverse, turning whatever was typed back into a number. It exists because the two
// halves have to agree: showing m:ss while parsing with parseFloat would read "1:30" as 1. The
// Time stepper's parser accepts m:ss AND a bare second count, since a phone's numeric keypad has
// no colon on it (see utils/datetime.js#parseDuration).
//
// `onPick` is the Time field's third mode, and ONLY the Time field's: with it the value stops
// being typed and becomes a target that opens a min/sec wheel (DurationWheel). Weight and Reps
// never pass it, so nothing above changes for them -- which is the point. A numeric keypad
// expresses a weight or a rep count exactly; it cannot express m:ss at all, because it has no
// colon key. That gap is what `parse`'s permissiveness was papering over.
//
// It stays a real <input>, read-only, rather than becoming a <button>. A button's accessible
// name comes from its text content, so it would announce as "1:30" instead of "Time" -- and
// aria-label="Time" is what both test layers, the screen reader, and the ± buttons' titles all
// agree this control is called. Read-only also suppresses the mobile keyboard on tap, which is
// the whole reason to open a picker instead.
// Press-and-hold repeats the step (hooks/useHoldRepeat.js). Four decisions in that wiring are
// easy to "tidy" into bugs:
//
//   * `onClick` is untouched, and the repeat hangs off onPointerDown. A tap never reaches the hold
//     delay, so every existing e2e and unit test that clicks these buttons keeps meaning what it
//     meant. The click of a press that DID repeat is swallowed, or a held button always lands one
//     step past wherever the repeat decided to stop.
//   * No setPointerCapture. Touch pointers get implicit capture at pointerdown, a window-level
//     pointerup covers the mouse, and jsdom implements none of the capture API -- so adding it
//     would buy nothing on the target device and cost every unit test that presses a button.
//   * No pointerleave. Touch cannot report it (implicit capture suppresses boundary events), so
//     wiring it would give mouse and touch different stop conditions for one gesture. The repeat
//     runs until you lift.
//   * `atMin` marks the decrement with aria-disabled and a dimmed class, never the `disabled`
//     attribute. A disabled button fails Playwright's actionability check, and two specs
//     deliberately step a control all the way down to its bound; it is also what keeps the log
//     screen's tap-to-clear escape hatch working on Time, where the dim and the hold floor are
//     deliberately different answers (see .claude/rules/log-screen.md).
//
// `max` is the most the field may hold (weights: FIELD_LIMITS.maxWeight, the DECIMAL(6,2) column).
// A typed value over it lands AT it, and "Up to 9,999.99" shows under the row until the field is
// touched again, so the number that is logged is the one on screen. Before it, 10000 (or "1e5")
// looked logged and failed at the server forever (Duet, 2026-12-18). + dims at the bound like - does
// at its own, and stops there.
//
// What can't be part of the number is refused as it is typed, with the reason in that same line
// (utils/typedNumber.js; `whole` for reps), so nothing typed is ever changed on the way out of the box.
export default function WeightRepsStepper({
  label,
  // The unit drawn under the number ("lb", "reps"; Duet loop 4). Decoration: the label carries it
  // for screen readers and tests ("Weight (lb)").
  unit,
  value,
  displayValue,
  // What the box holds while it is typed in, where that isn't displayValue: 2000 for a "2,000", so
  // deleting a digit can't leave "2,00", which reads as 2.
  typedValue,
  parse,
  onDec,
  onInc,
  onChange,
  onPick,
  size = 'lg',
  atMin = false,
  holdFloor = atMin,
  repeatOnHold = true,
  // Draws the value as a gentle "fill me in" (a first set of an exercise that expects a weight).
  highlight = false,
  // Told what the field holds while it is being typed in: 'typed', 'empty', or null once it is left. A
  // value commits on blur, so without this a button that waits for a number (Log set's "Enter a
  // weight") would still be disabled at the instant a thumb taps it straight after typing, and the tap
  // would be lost.
  onTypingChange,
  max,
  whole = false,
  // The log screen's entry card labels each value once, by the caption under its number (Duet loop 5,
  // N32): no row label, and the controls centre. `label` stays the field's accessible name.
  hideLabel = false,
  // Ready to type into as its dialog opens (shared/Modal.jsx reads the mark).
  startHere = false,
}) {
  // The unit shows once, by the number (Duet loop 4 round 2): "Weight (lb)" reads as "Weight" here,
  // and stays the field's name for screen readers and tests.
  const shownLabel = unit ? label.replace(` (${unit})`, '') : label;
  // Press-and-hold repeats, via the one hold mechanism (hooks/useHoldRepeat.js). It lives on the
  // primitive rather than at the two call sites so the log screen and EditSetModal cannot drift.
  //
  // `watch` is `value`, the number the step is expected to move; the hook uses it only to notice
  // that stepping has stopped achieving anything. `floor` is the caller's own answer to "another
  // step here would be pointless or unwanted": the decrement's is the caller's, the increment's is
  // `max`.
  const dec = useHoldRepeat({ onRepeat: onDec, watch: value, floor: holdFloor, enabled: repeatOnHold });
  const atMax = max != null && value != null && value >= max;
  const inc = useHoldRepeat({ onRepeat: onInc, watch: value, floor: atMax, enabled: repeatOnHold });
  // Why the last keystroke, commit or + didn't go through as asked; cleared the next time the field
  // is touched.
  const [note, setNote] = useState(null);
  // Leaving the box puts the line up or takes it away, and the tap that leaves it is often on Log set,
  // just below: it moved 25px mid-tap and the set was not logged.
  const shownNote = useHeldDuringAnyTap(note);
  const isLarge = size === 'lg';
  // Base class always present -- the landscape rules and the e2e helpers both key off it.
  const btnClass = `stepper-circle-btn${isLarge ? '' : ' stepper-circle-btn-sm'} pressable`;
  const valueClassBase = `stepper-value${isLarge ? '' : ' stepper-value-sm'}${onPick ? ' stepper-value-pick' : ''}${highlight ? ' stepper-value--needed' : ''}`;

  // Uncontrolled while focused (`draft`), controlled by `value` otherwise. A plain
  // controlled input re-renders on every keystroke with the PARSED value, which strips a
  // trailing "." the instant it's typed ("12." -> parseFloat -> 12 -> rendered back as
  // "12") and makes a decimal impossible to enter digit by digit. Committing only on
  // blur/Enter keeps typing free-form and mirrors the old keypad's explicit "Done".
  const [draft, setDraft] = useState(null);
  // What the box held when it was tapped.
  const before = useRef('');
  const selectOnFocus = useSelectOnFocus((e) => {
    // Seeds with displayValue so a formatted field (Time) stays formatted while you edit
    // it -- swapping "1:00" for "60" the instant you tap is a value changing shape under
    // your finger, and it silently teaches that only raw seconds are accepted.
    const text = String(typedValue ?? displayValue ?? value ?? '');
    // Written here as well, before selecting: "2,000" becoming "2000" in the render after
    // this would drop the selection, and typing 5000 would then read "20005000".
    if (e.target.value !== text) e.target.value = text;
    before.current = text;
    setDraft(text);
    setNote(null);
  });
  // A long number shrinks to fit, so "9999.99" shows whole rather than "9999." (Duet loop 5, L2).
  const shownLength = String(draft ?? displayValue ?? value ?? '').length;
  const fitClass = shownLength >= 7 ? ' stepper-value--fit-2' : shownLength === 6 ? ' stepper-value--fit-1' : shownLength === 5 ? ' stepper-value--fit-0' : '';

  const valueClass = valueClassBase + fitClass;

  function commit(raw) {
    setDraft(null);
    onTypingChange?.(null);
    const typed = parse ? parse(raw) : typedNumber(raw);
    // A lone "." is no number: the box goes back to the one it had, and one that was blank and still is
    // hasn't changed. Emptied is null, for the caller to ask again: it was 0, which saved a number
    // nobody entered (Nate, 2026-12-26).
    if (typed == null && !parse && (raw.trim() !== '' || before.current === '')) return;
    const over = max != null && typed > max;
    setNote(over ? `Up to ${formatMax(max)}` : null);
    onChange(over ? max : typed);
  }

  // The Time field reads its own text (`parse`).
  const refused = (text) => (parse ? null : refusedReason(text, { whole }));

  return (
    <div
      className="stepper-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: hideLabel ? 'center' : 'space-between',
        gap: 'var(--space-3)',
        marginBottom: isLarge ? 'var(--stepper-row-gap, var(--space-5))' : 'var(--space-4)',
        minWidth: 0,
        flexWrap: 'wrap',
        rowGap: 'var(--space-2)',
      }}
    >
      {/* The controls never shrink; where the label does not fit beside them (a 320px phone) it
          wraps onto its own line above them, on every row alike. When the controls were free to
          shrink, a label that wrapped narrowed its own row's controls and put its - and + out of
          line with the row below. */}
      {!hideLabel && (
        <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-muted)', whiteSpace: 'nowrap' }}>{shownLabel}</div>
      )}
      <div
        className="stepper-controls"
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--stepper-gap, var(--space-3))', flexShrink: 0, marginLeft: hideLabel ? undefined : 'auto' }}
      >
        <button
          type="button"
          onPointerDown={dec.onPointerDown}
          // Swallows the trailing click of a press that repeated -- otherwise a one-second hold
          // lands N repeats PLUS one more step on release, which on the Time control would walk
          // back off the floor the repeat just stopped at.
          onClick={(e) => {
            if (dec.wasRepeating()) return;
            setNote(null);
            onDec(e);
          }}
          title={`Decrease ${label}`}
          // aria-disabled, never `disabled`: a disabled button fails Playwright's actionability
          // check, and two existing specs deliberately step this control all the way down to its
          // bound. It also keeps the log screen's tap-to-clear escape hatch alive, which is the
          // one place the dim and the hold floor legitimately disagree.
          aria-disabled={atMin || undefined}
          className={`${btnClass}${atMin ? ' stepper-circle-btn--at-bound' : ''}`}
        >
          &minus;
        </button>
        <span className={unit ? 'stepper-value-wrap' : 'stepper-value-plain'}>
        {onPick ? (
          <input
            type="text"
            readOnly
            className={valueClass}
            value={displayValue ?? value ?? ''}
            placeholder="—"
            aria-label={label}
            aria-haspopup="dialog"
            onClick={onPick}
            // Space and Enter, because read-only or not this is now behaving as a button and
            // both are what a keyboard user will reach for. Space would otherwise scroll the
            // page out from under the control it was meant to open.
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPick();
              }
            }}
          />
        ) : onChange ? (
          <input
            type="text"
            inputMode={whole ? 'numeric' : 'decimal'}
            className={valueClass}
            value={draft ?? displayValue ?? value ?? ''}
            placeholder="—"
            aria-label={label}
            data-autofocus={startHere ? '' : undefined}
            // Select-all on focus is the whole trick -- see the header comment. The first
            // keystroke replaces the selection, which is exactly the "replace, don't
            // append" behaviour the keypad used to fake with a manual "fresh buffer" flag.
            {...selectOnFocus}
            // Refused before it lands, so the number that was selected stays selected.
            onBeforeInput={(e) => {
              const reason = refused(textAfter(e));
              if (reason) e.preventDefault();
              setNote(reason);
            }}
            onChange={(e) => {
              // The same rule for what beforeinput doesn't see (a paste, some keyboards).
              const reason = refused(e.target.value);
              setNote(reason);
              if (reason) return;
              setDraft(e.target.value);
              onTypingChange?.(e.target.value.trim() === '' ? 'empty' : 'typed');
            }}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => {
              // Commits via the blur handler above; Enter shouldn't submit anything else
              // on this screen (there's no surrounding <form>), just close the keyboard.
              if (e.key === 'Enter') e.target.blur();
            }}
          />
        ) : (
          <div className={valueClass}>{displayValue ?? value}</div>
        )}
        {unit && <span className="stepper-unit" aria-hidden="true">{unit}</span>}
        </span>
        <button
          type="button"
          onPointerDown={inc.onPointerDown}
          onClick={(e) => {
            if (inc.wasRepeating()) return;
            if (atMax) {
              setNote(`Up to ${formatMax(max)}`);
              return;
            }
            onInc(e);
          }}
          title={`Increase ${label}`}
          aria-disabled={atMax || undefined}
          className={`${btnClass}${atMax ? ' stepper-circle-btn--at-bound' : ''}`}
        >
          +
        </button>
      </div>
      {shownNote && (
        <p className="stepper-cap-note" role="status">
          {shownNote}
        </p>
      )}
    </div>
  );
}

const maxFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

function formatMax(max) {
  return maxFormat.format(max);
}
