import { SIGN_UP_COLORS } from '../../utils/personColors';

// "Your color", a field of the sign-up form right under the name (Nate, 2026-12-30: "part of the form instead of
// directly under the pill"). One is picked from the start, so nothing is asked for; the pill over the form
// (YouPill.jsx) wears it at once.
export default function YouColors({ color, onColor, labelStyle }) {
  return (
    <div className="you-colors-field" role="group" aria-labelledby="you-colors-label">
      <span id="you-colors-label" style={labelStyle}>Your color</span>
      <div className="you-colors">
        {SIGN_UP_COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            className="you-color"
            style={{ '--you': c.hex }}
            aria-label={c.name}
            aria-pressed={c.key === color}
            // The keyboard stays up, so a color picked while typing doesn't close it and move the page.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onColor(c.key)}
          >
            <span />
          </button>
        ))}
      </div>
    </div>
  );
}
