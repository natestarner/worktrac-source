import { FIELD_LIMITS } from './fieldLimits';

// What a number box (WeightRepsStepper, TargetField) takes as it is typed. Anything it can't use is
// refused at the keystroke, with a reason to show, so what is on screen is always what gets saved.
// Before, the text was read on leaving the box: 1,250 was saved as 1, 62,5 as 62, letters as 0 and
// 5.5 reps as 6, without a word (Duet, 2026-12-25).
//
// A comma is a decimal point on many phones and a thousands mark in "1,250". Which one is certain: a
// weight has at most two decimals (DECIMAL(6,2)), so three digits after a comma are thousands.

const WHOLE = /^\d*$/;
const DECIMAL = /^\d*(?:[.,]\d{0,2})?$/;
const THOUSANDS = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{0,2})?$/;

const upTo = (max) => `Up to ${max.toLocaleString('en-US')}`;

// Why `text` can't be in the box, or null when it can. `text` may be half typed ("62,").
export function refusedReason(text, { whole = false } = {}) {
  const typed = text.trim();
  if (whole) {
    if (!WHOLE.test(typed)) return /^\d*[.,]\d*$/.test(typed) ? 'Whole numbers only' : 'Numbers only';
    return Number(typed) > FIELD_LIMITS.maxReps ? upTo(FIELD_LIMITS.maxReps) : null;
  }
  if (DECIMAL.test(typed) || THOUSANDS.test(typed)) return null;
  return /^\d*[.,]\d{3,}$/.test(typed) ? 'Up to 2 decimals' : 'Numbers only';
}

// The number in a box, or null when it holds none ("", ".").
export function typedNumber(text) {
  const typed = text.trim();
  const plain = THOUSANDS.test(typed) ? typed.replaceAll(',', '') : typed.replace(',', '.');
  if (!/\d/.test(plain)) return null;
  const value = Number(plain);
  return Number.isFinite(value) ? value : null;
}

// For onBeforeInput: the text the box would hold after this keystroke.
export function textAfter(event) {
  const { value, selectionStart, selectionEnd } = event.target;
  return value.slice(0, selectionStart) + (event.data ?? '') + value.slice(selectionEnd);
}
