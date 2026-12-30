import { createPortal } from 'react-dom';
import logo from '../../assets/huddle-lockup-horizontal-ondark.svg';
import { useAuth } from '../../context/AuthContext';
import { useArrival } from '../../hooks/useArrival';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { settle } from '../../lib/motion';
import { PLANS, planCopy } from './planCopy';
import UnlockPicture from './UnlockPictures';
import { unlocksAway, unlocksIn } from './unlockMotion';

// The moment a checkout actually lands: "Unlocks", picked by Nate from ten sketches (2026-12-30) in place of a card
// with confetti. What is drawn here is the end of it, everything open; unlockMotion.js puts the padlocks on and takes
// them off. "Done" and Escape close it, from the first frame; a tap anywhere else only finishes the movement.
//
// Lives in components/billing/ rather than shared/ because, unlike the PR celebration (triggerable
// from anywhere a set gets logged), this has exactly one call site: BillingTab's checkout-reconcile
// effect. That's local, ephemeral UI state, not the kind of cross-screen state UIContext exists for.
//
// ⚠️ TAKES THE TIER. It said "Welcome to Huddle Plus" as a literal, under a line about history,
// records and import -- so a trainer finishing a Pro checkout was congratulated on unlocking four
// things they already had and none of the four they had just bought. Everything it says comes from
// planCopy, the same map the billing screen and the header pill read.
//
// Unknown or absent tier falls back to Plus's wording rather than rendering nothing: this is a
// transient congratulation over a payment that HAS succeeded, and showing no celebration at all
// after a successful checkout reads as "did that work?" -- the opposite failure from the badge's,
// where silence is the safe answer because it self-corrects on the next /me.
//
// ⚠️ THE GUARD ASKS FOR THE COPY, NOT FOR A RECOGNISED TIER. `planCopy('FREE')` returns a
// real entry whose `opened` is null -- nobody celebrates arriving at Free -- so a `?? PLANS.PLUS`
// fallback keyed on the ENTRY slipped straight past it and rendered "Welcome to Huddle Free" under
// an empty line. That is reachable: the auth snapshot still says FREE for the moment between a
// checkout landing and /me catching up, and it stays FREE indefinitely whenever the webhook rather
// than the reconcile is what applies the purchase. Caught by billing.spec.ts, which drives the real
// redirect; no unit test had the timing to see it.
export default function PlusCelebration({ plan, onDismiss }) {
  const { people } = useAuth();
  const named = planCopy(plan);
  const { name, opened } = named?.opened ? named : PLANS.PLUS;
  const everyone = people ?? [];
  const ref = useArrival(unlocksIn);
  const done = () => {
    unlocksAway(ref.current);
    onDismiss();
  };
  useDialogFocus(ref, done);

  return createPortal(
    <div ref={ref} className="unlocks" role="dialog" aria-modal="true" aria-label={`Welcome to Huddle ${name}`} tabIndex={-1} data-scroll-lock="" onPointerDown={settle}>
      <div className="unlocks-body">
        <span className="unlocks-room" aria-hidden="true" />
        <div className="unlocks-brand">
          <img src={logo} alt="Huddle" />
          <span className="unlocks-plan">
            <span className="unlocks-halo" aria-hidden="true" />
            {name}
          </span>
        </div>
        <ul className="unlocks-tiles">
          {opened.tiles.map(({ id, label, spoken }) => (
            <li key={id} className="unlocks-tile">
              <span className="unlocks-lit" aria-hidden="true" />
              <span className="unlocks-pic" aria-hidden="true">
                <span className="unlocks-open">
                  <UnlockPicture id={id} people={everyone} />
                </span>
              </span>
              <span className="unlocks-label">{label}</span>
              {spoken && <span className="sr-only">{spoken}</span>}
            </li>
          ))}
        </ul>
        <div className="unlocks-say">
          <h2>It’s all open</h2>
          <p>{opened.also?.text ?? (everyone.length > 1 ? opened.forWhom : opened.forOne)}</p>
        </div>
        {/* Soft, never a solid orange block on the dark card (Nate, 2026-12-26). */}
        <button type="button" className="dark-card-button pressable" onClick={done}>
          Done
        </button>
      </div>
    </div>,
    document.body,
  );
}
