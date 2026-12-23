import { initialsOf } from '../../utils/routineCard';
import { INITIALS_ICON } from '../../utils/exerciseIcons';

// A simple icon (utils/exerciseIcons.js), drawn to fill whatever square it is put in: a picker chip's
// 38px, a list's 56px, the player's whole hero. One SVG scales with its box, so no size needs its own
// rule. Two fixed colors from the drawings themselves, dark for the frame and clay for the load, since
// the square behind them is cream in both themes.
const INK = 'var(--exercise-art-ink)';
const LOAD = 'var(--exercise-art-load)';

const ART = {
  'icon-dumbbell': (
    <>
      <path d="M20 32h24" stroke={INK} strokeWidth="4" />
      <rect x="15" y="21" width="7" height="22" rx="2.5" fill={LOAD} />
      <rect x="42" y="21" width="7" height="22" rx="2.5" fill={LOAD} />
      <rect x="9.5" y="25.5" width="4" height="13" rx="2" fill={INK} />
      <rect x="50.5" y="25.5" width="4" height="13" rx="2" fill={INK} />
    </>
  ),
  'icon-barbell': (
    <>
      <path d="M6 32h52" stroke={INK} strokeWidth="3" />
      <rect x="16" y="17" width="6" height="30" rx="2.5" fill={LOAD} />
      <rect x="42" y="17" width="6" height="30" rx="2.5" fill={LOAD} />
      <rect x="10.5" y="23" width="4" height="18" rx="2" fill={INK} />
      <rect x="49.5" y="23" width="4" height="18" rx="2" fill={INK} />
    </>
  ),
  'icon-kettlebell': (
    <>
      <path d="M23.5 30 21.6 19.5A5 5 0 0 1 26.5 13.500h11a5 5 0 0 1 4.9 6L40.5 30" stroke={INK} strokeWidth="4" fill="none" />
      <path d="M32 25c9 0 15 6.2 15 14 0 4.6-2 8.3-5 11H22c-3-2.7-5-6.4-5-11 0-7.8 6-14 15-14Z" fill={LOAD} />
    </>
  ),
  'icon-machine': (
    <>
      <path d="M14 52V12h30v9M10 52h44" stroke={INK} strokeWidth="3.5" fill="none" />
      <path d="M44 21v7" stroke={INK} strokeWidth="2.5" />
      <path d="M36 28h16" stroke={INK} strokeWidth="3.5" />
      <rect x="20" y="28" width="12" height="5" rx="1.5" fill={LOAD} />
      <rect x="20" y="35" width="12" height="5" rx="1.5" fill={LOAD} />
      <rect x="20" y="42" width="12" height="5" rx="1.5" fill={LOAD} />
    </>
  ),
  'icon-bodyweight': (
    <>
      <circle cx="32" cy="14.5" r="5.5" fill={LOAD} />
      <path d="M14 24.500c6 2.3 12 3 18 3s12-.7 18-3M32 27.500V39M32 38l-7.5 15M32 38l7.5 15" stroke={INK} strokeWidth="4.5" fill="none" />
    </>
  ),
  'icon-cardio': (
    <>
      <path d="M32 51S11 39.5 11 25.500C11 18.5 16 14 21.7 14c4.3 0 8 2.4 10.3 6.300C34.3 16.4 38 14 42.3 14 48 14 53 18.5 53 25.5 53 39.5 32 51 32 51Z" fill={LOAD} />
      <path d="M16 32h9l4-8 6 15 4-7h9" stroke="var(--exercise-art-ground)" strokeWidth="3" fill="none" />
    </>
  ),
  'icon-timer': (
    <>
      <circle cx="32" cy="36" r="16.5" stroke={INK} strokeWidth="3.5" fill="none" />
      <path d="M27 11.500h10M32 12v7M45.5 20.500l3 3" stroke={INK} strokeWidth="3.5" />
      <path d="M32 36V25a11 11 0 0 1 11 11Z" fill={LOAD} />
    </>
  ),
};

export default function ExerciseIconArt({ iconKey, name }) {
  return (
    <svg
      viewBox="0 0 64 64"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // Inline, so a list's own rule for the placeholder dumbbell's size can't shrink it.
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      {iconKey === INITIALS_ICON ? (
        <text x="32" y="32" dy="0.36em" textAnchor="middle" fill={INK} fontSize="24" fontWeight="700">
          {initialsOf(name)}
        </text>
      ) : (
        ART[iconKey]
      )}
    </svg>
  );
}
