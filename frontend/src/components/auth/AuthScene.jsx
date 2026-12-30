import { useLayoutEffect, useRef, useState } from 'react';
import phoneScreen from '../../assets/device-iphone.jpg';
import logoLight from '../../assets/huddle-lockup-horizontal-onlight.svg';
import logoDark from '../../assets/huddle-lockup-horizontal-ondark.svg';
import { openAtTop } from './pillIntoApp';

// What stands beside the form on the signed-out screens: the mark's circles, the website's line and Huddle on
// a phone at the website's angle (index.css, .auth-scene). From 900px it is the left half of the page; on an
// upright tablet only the circles show, around the card; on a phone there is nothing.
//
// All of it is decoration, so it is hidden from screen readers and the form never waits for it. The picture
// loads only where it shows (`lazy`: a phone never downloads it), and if it can't load, the phone goes too,
// rather than standing there with a blank screen.
//
// ⚠️ The picture IS the website's own hero picture, file for file: when that one changes, this one changes
// (Nate, 2026-12-26). e2e/tools/marketing-demo-shots.mjs saves both and scripts/check-marketing.sh fails
// when they differ.
//
// `withLogo` puts a small Huddle above the line. Only the welcome screen on a phone shows it, where the scene
// IS the page (index.css, .auth-page--welcome); everywhere else the form has its own.
//
// To show a photo or a short video here one day, replace <PhonePicture /> alone.
export default function AuthScene({ withLogo = false }) {
  // Every signed-out page has a scene, so this is where one opens at its top.
  const scene = useRef(null);
  useLayoutEffect(() => openAtTop(scene.current.parentElement), []);

  return (
    <div ref={scene} className="auth-scene" aria-hidden="true">
      <span className="auth-orb auth-orb--orange" />
      <span className="auth-orb auth-orb--amber" />
      <span className="auth-orb auth-orb--rust" />
      <div className="auth-scene-content">
        {withLogo && (
          <picture className="auth-scene-logo">
            <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
            <img src={logoLight} alt="" />
          </picture>
        )}
        <p className="auth-scene-line">
          One screen, <em>everyone’s</em> workout.
        </p>
        <PhonePicture />
      </div>
    </div>
  );
}

function PhonePicture() {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <div className="auth-phone-stage">
      <div className="auth-phone">
        <div className="auth-phone-screen">
          <div className="auth-phone-status">
            <span>9:41</span>
            <svg viewBox="0 0 74 13" focusable="false">
              <g fill="currentColor">
                <rect x="0" y="8" width="3" height="4" rx="1" />
                <rect x="5" y="6" width="3" height="6" rx="1" />
                <rect x="10" y="3.5" width="3" height="8.5" rx="1" />
                <rect x="15" y="1" width="3" height="11" rx="1" />
                <path d="M31 3.2a9.6 9.6 0 0 1 7.6 3.1l1.3-1.4A11.5 11.5 0 0 0 31 1.2a11.5 11.5 0 0 0-8.9 3.7l1.3 1.4A9.6 9.6 0 0 1 31 3.2Zm0 3.6a6 6 0 0 1 4.9 2.2l1.3-1.4A7.9 7.9 0 0 0 31 4.8a7.9 7.9 0 0 0-6.2 2.8L26.1 9A6 6 0 0 1 31 6.8Zm0 3.5a2.6 2.6 0 0 1 2.3 1.2L31 13l-2.3-1.5a2.6 2.6 0 0 1 2.3-1.2Z" />
                <rect x="46.5" y="1.5" width="24" height="10" rx="3" fill="none" stroke="currentColor" strokeOpacity=".4" />
                <rect x="48.5" y="3.5" width="20" height="6" rx="1.6" />
                <path d="M72 5v3a1.6 1.6 0 0 0 0-3Z" fillOpacity=".45" />
              </g>
            </svg>
          </div>
          <img src={phoneScreen} alt="" width="800" height="1625" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        </div>
      </div>
    </div>
  );
}
