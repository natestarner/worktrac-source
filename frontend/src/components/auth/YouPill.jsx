import { SIGN_UP_COLORS, colorByKey } from '../../utils/personColors';
import { NewPersonCircle } from '../shared/PersonCircle';
import { IconUser } from '../shared/icons';
import AuthBack from './AuthBack';

// The head of a sign-up page: the pill the person will have at the top of the app, filling in as they type, and the
// colors to pick from under it (Nate, 2026-12-30: "watch that pill seamlessly get placed at the top of the app where
// it will be permanently"). It is the app's own pill, at its own size, so entering the app only moves it
// (pillIntoApp.js). Decoration for a screen reader, which has the name's own field; the colors are buttons.
//
// `onColor` absent (the emailed code's page) shows the pill alone, where it stood.
export default function YouPill({ name, color, typing = false, onColor, onBack }) {
  const called = name.trim();
  return (
    <div className={`you${typing ? ' you--typing' : ''}${onColor ? '' : ' you--set'}`} style={{ '--you': colorByKey(color).hex }}>
      <span className="you-light" aria-hidden="true" />
      {onBack && <AuthBack onClick={onBack} />}
      <div className="you-pill-place" aria-hidden="true">
        <span className="person-pill person-pill--on you-pill" data-you-pill="">
          <span className="person-pill-avatar-wrap">
            <NewPersonCircle name={called} colorKey={color} size={26} />
            {!called && <IconUser size={16} className="you-nobody" />}
          </span>
          <span className="person-pill-name">{called || 'You'}</span>
        </span>
      </div>
      {onColor && (
        <div className="you-colors" role="group" aria-label="Your color">
          {SIGN_UP_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              className="you-color"
              aria-label={c.name}
              aria-pressed={c.key === color}
              // The keyboard stays up, so a color picked while typing doesn't close it and move the page.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onColor(c.key)}
            >
              <span style={{ background: c.hex }} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
