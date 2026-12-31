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
// Six boxes are drawn under the one real field, which lies over them with its own text and caret unseen, so typing, iOS's
// suggestion and Paste are the browser's own (Nate picked "The letter", 2026-12-31). Six fields would lose all three.
//
// No placeholder: "123456" read as a real code (1.5 test pass), and the label names the field.
export default function CodeInput({ value, onChange, style, invalid = false, ...rest }) {
  // Pasting over a code that is already there replaces it. Left to the browser, the new digits land
  // after the old ones and the box keeps the first six, so nothing seems to happen.
  function onPaste(e) {
    const pasted = codeFromInput(e.clipboardData?.getData('text'));
    if (pasted.length !== CODE_LENGTH) return;
    e.preventDefault();
    onChange(pasted);
  }

  // A digit typed after a refused code starts the next one.
  function onType(e) {
    const digits = e.target.value.replace(/\D/g, '');
    const next = invalid && value.length === CODE_LENGTH && digits.length > CODE_LENGTH && digits.startsWith(value);
    onChange(next ? digits.slice(CODE_LENGTH) : codeFromInput(e.target.value));
  }

  // A tap anywhere writes on from the last digit: the caret is drawn there, wherever the browser put its own.
  function onSelect({ target }) {
    const end = target.value.length;
    if (target.selectionStart === target.selectionEnd && target.selectionStart !== end) target.setSelectionRange(end, end);
  }

  return (
    <div className={`code-box${invalid || rest.error ? ' code-box--invalid' : ''}`} style={style}>
      <div className="code-cells" aria-hidden="true">
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <span key={i} className={`code-cell${value[i] ? ' code-cell--in' : ''}${i === Math.min(value.length, CODE_LENGTH - 1) ? ' code-cell--next' : ''}`}>
            {value[i] && <b key={value[i]}>{value[i]}</b>}
          </span>
        ))}
      </div>
      <Input
        name="one-time-code"
        autoComplete="one-time-code"
        inputMode="numeric"
        className="code-field"
        value={value}
        onChange={onType}
        onPaste={onPaste}
        onSelect={onSelect}
        invalid={invalid}
        {...rest}
      />
    </div>
  );
}
