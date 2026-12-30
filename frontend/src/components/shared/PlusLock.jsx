import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useBillingChannel } from '../../hooks/useBillingChannel';
import { useWorkoutRunning } from '../../hooks/useWorkoutRunning';
import { IconLock } from './icons';

// The one look for a CONTROL only Plus has (Nate, 2026-12-30): the real field or button, resting, with its own name,
// a small lock and "Unlock with Plus". PlusUpsell is the other half: a line about workouts that Free doesn't show.
//
// The caller decides whether the plan includes the feature (planIncludes) and says what it is for, under it. One
// quiet spot per feature, and never one over the part that is free.
//
// During a workout, and where there is nothing to buy (billing channel 'none'), the fact stays and the lock goes:
// "Part of Plus", with nothing to tap.
//
// A tap leads to Plan & billing with this feature first (`feature` is an id in planCopy's PLUS_BENEFITS), and an
// upgrade ends back here. `reopen` is the sheet this is on and what was typed in it (hooks/useReopen.js); `after` is
// somewhere better to end than here. `onLeave` closes what this sits in.
export default function PlusLock({ label, feature, reopen, after, onLeave }) {
  const location = useLocation();
  const navigate = useNavigate();
  const channel = useBillingChannel();
  const running = useWorkoutRunning();

  if (channel === 'none' || running) {
    return (
      <div className="plus-lock">
        <span className="plus-lock-name">{label}</span>
        <span className="plus-lock-part">Part of Plus</span>
      </div>
    );
  }

  const here = `${location.pathname}${location.search}`;
  function leave() {
    onLeave?.();
    if (reopen) navigate(here, { replace: true, state: { ...location.state, reopen } });
  }
  return (
    <Link
      to="/app/billing"
      state={{ feature, after, from: { path: after ?? here, reopen } }}
      className="plus-lock pressable"
      onClick={leave}
    >
      <span className="plus-lock-name">{label}</span>{' '}
      <span className="plus-lock-say">
        <IconLock size={15} strokeWidth={2.2} aria-hidden="true" />
        Unlock with Plus
      </span>
    </Link>
  );
}
