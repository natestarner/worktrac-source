import { NewPersonCircle } from '../shared/PersonCircle';
import { IconUser } from '../shared/icons';
import AuthBack from './AuthBack';

// The head of a sign-up page: the pill the person will have at the top of the app, filling in as they type and pick a
// color in the form under it (YouColors.jsx; Nate, 2026-12-30: "watch that pill seamlessly get placed at the top of the app where
// it will be permanently"). It is the app's own pill, at its own size on a phone, so entering the app only moves it
// (pillIntoApp.js). Decoration for a screen reader, which has the name's own field.
//
// Only the pill wears their color, never the page behind it (Nate, 2026-12-30).
//
// It is in sight while they type because the page is short, never because something holds it there: on a phone the
// whole form fits over the keyboard, so Safari has no reason to move the page (index.css, ".auth-page--you"). Don't
// make it sticky, follow visualViewport or change its size on focus: it jittered on a real iPhone, as the exercise
// search did (docs/incidents/2026-11-26-search-layer-sized-from-visual-viewport.md).
export default function YouPill({ name, color, onBack }) {
  const called = name.trim();
  return (
    <div className="you">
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
    </div>
  );
}
