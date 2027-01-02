import { MARK_CIRCLES } from '../shared/huddleMarkGeometry';

// Where the code went, as an envelope: the address, a way to correct it, and a Huddle stamp (Nate picked "The letter",
// 2026-12-31). The letter slides in and the stamp lands, once, and neither moves the box below: iOS drops its Paste
// menu if that moves (CodeInput.jsx).
export default function CodeLetter({ email, onChangeEmail, disabled }) {
  return (
    <div className="code-letter">
      <Stamp />
      <small>We sent a 6-digit code to</small>
      <strong>
        <Address email={email} />
      </strong>
      <button type="button" className="code-link code-letter-change pressable" onClick={onChangeEmail} disabled={disabled}>
        Change email
      </button>
    </div>
  );
}

// A long one breaks before the @, and is shown whole: this is where a typing mistake is seen (LOOK-F6).
function Address({ email }) {
  const at = email.lastIndexOf('@');
  if (email.length <= 25 || at < 1) return email;
  return (
    <span className="code-letter-address">
      <span>{email.slice(0, at)}</span>
      <span>{email.slice(at)}</span>
    </span>
  );
}

const W = 46;
const H = 54;
const along = (length, count) => Array.from({ length: count + 1 }, (_, i) => (length * i) / count);
const HOLES = [...along(W, 8).flatMap((x) => [[x, 0], [x, H]]), ...along(H, 9).flatMap((y) => [[0, y], [W, y]])];

// Paper white in the dark too, like the mark on it: it is a thing lying on the letter, not a surface of the app.
function Stamp() {
  return (
    <svg className="code-stamp" viewBox="-44 -1 91 56" aria-hidden="true" focusable="false">
      <mask id="code-stamp-edge">
        <rect width={W} height={H} fill="#fff" />
        {HOLES.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="2.1" fill="#000" />
        ))}
      </mask>
      <path className="code-stamp-waves" d="M-42 15q6-5 12 0t12 0 12 0M-42 23q6-5 12 0t12 0 12 0M-42 31q6-5 12 0t12 0 12 0" />
      <g className="code-stamp-paper">
        <g mask="url(#code-stamp-edge)">
          <rect width={W} height={H} fill="#fff" />
          <rect x="5" y="5.4" width="36" height="43" rx="1.5" fill="#fbe9e0" />
        </g>
        <g transform="translate(10.4 16) scale(.208)">
          {MARK_CIRCLES.map(({ id, cx, cy, r, fill }) => (
            <circle key={id} cx={cx} cy={cy} r={r} fill={id === 'cream' ? '#fffaf0' : fill} stroke={id === 'cream' ? '#cdbfa8' : undefined} strokeWidth="3" />
          ))}
        </g>
      </g>
    </svg>
  );
}
