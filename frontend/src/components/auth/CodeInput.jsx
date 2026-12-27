import Input from '../shared/Input';
import { CODE_LENGTH, codeFromInput } from '../../utils/verificationCode';

// The box an emailed 6-digit code goes in: confirming a new account, resetting a password, changing
// an email. One component, so all three take a code the same way. `onChange` gets the digits.
//
// An ordinary paste has to work here, because nothing else on these screens offers one. A "Paste
// code" link used to: it was a way round two faults that are both fixed (native-apps-reference.md,
// "Pasting an emailed code"), and iOS asked permission each time it was tapped (Nate, 2026-12-26).
// - No maxLength: the browser cuts a paste to it before the digits are pulled out.
// - Nothing on the page may move when the box takes focus: iOS drops its Paste menu if the box
//   moves under it (.code-screen, index.css).
// - `one-time-code` is what makes iOS, Android and password managers offer the code themselves.
//
// No placeholder: "123456" read as a real code (1.5 test pass), and the label names the field.
export default function CodeInput({ value, onChange, style, ...rest }) {
  // Pasting over a code that is already there replaces it. Left to the browser, the new digits land
  // after the old ones and the box keeps the first six, so nothing seems to happen.
  function onPaste(e) {
    const pasted = codeFromInput(e.clipboardData?.getData('text'));
    if (pasted.length !== CODE_LENGTH) return;
    e.preventDefault();
    onChange(pasted);
  }

  return (
    <Input
      name="one-time-code"
      autoComplete="one-time-code"
      inputMode="numeric"
      value={value}
      onChange={(e) => onChange(codeFromInput(e.target.value))}
      onPaste={onPaste}
      // Deliberate one-off, outside the type scale: a 6-digit code read back off a phone is the
      // whole job of these screens, and the tracking only works at a display size. --text-2xl would
      // overflow the narrow card at this tracking.
      style={{ textAlign: 'center', fontSize: 24, letterSpacing: '0.3em', ...style }}
      {...rest}
    />
  );
}
