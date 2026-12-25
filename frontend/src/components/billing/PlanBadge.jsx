import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import HuddleMark from '../shared/HuddleMark';
import { isKnownPlan } from '../../utils/planFeatures';
import { planCopy } from './planCopy';
import { useBillingChannel } from '../../hooks/useBillingChannel';
import { useAccountAccess } from '../../hooks/useAccountAccess';

// Whether this household has a "Go Plus" to offer: the owner of a Free household, somewhere Plus can
// be bought. Also asked by the phone's account menu, which carries the offer there (UserMenu.jsx).
export function useGoPlus() {
  const { account } = useAuth();
  const channel = useBillingChannel();
  const { isOwner } = useAccountAccess();
  return isOwner && account?.plan === 'FREE' && channel !== 'none';
}

// The household's plan, in the header, immediately left of the account menu. Phones have no header row:
// "Go Plus" is in the account menu there, and a paid plan's name is on Plan & billing.
//
// THREE states, and the third is the one that matters. An auth snapshot written before billing
// shipped carries no `plan` key, so it hydrates as undefined -- and showing "Go Plus" to someone who
// already pays is the worst bug this component can have. Unknown therefore renders NOTHING, and
// self-corrects on the next /me. Absence is the safe default in a way that guessing never is.
//
// It reads `account.plan` -- the DERIVED entitlement carried in the auth snapshot -- rather than
// the subscription query, so it renders correctly on a cold offline boot with no network at all.
// The cost is that it cannot distinguish PAST_DUE (which derives to PLUS, deliberately: a household
// mid-dunning keeps access). Surfacing "your card failed, fix it" belongs with the Stripe work
// that makes the state reachable in the first place, and on the billing screen, which already
// reads the full status. Adding a network-dependent query here to say it sooner would trade a
// correct offline header for a marginally earlier warning.
//
// THE MARK LEADS EVERY PHRASE THAT NAMES THE PRODUCT, on both plans. It used to appear only on the
// Plus pill, with Free getting an outline star -- the mark meaning "you have this", the star meaning
// "not yet". That reading is gone: the mark now means Huddle Plus the PRODUCT, so "Go Plus" reads as
// "go Huddle Plus" rather than as a generic upsell, and the same convention holds wherever Plus is
// named as a product (BillingTab's plan heading, PlusCelebration, HistoryWindowModal's benefits
// block). What still signals possession is the PILL, not the glyph -- .plan-badge--plus's fixed
// bright identity colours against this one's transparent outline. See .claude/rules/billing.md.
//
// Labelled "Go Plus", NOT "Upgrade to Plus": a Free household standing on /app/billing has this
// control and that screen's primary button on screen together, and two controls sharing an
// accessible name make every Playwright getByRole(name: 'Upgrade to Plus') a strict-mode violation.
// The two strings are mutually non-containing, per frontend-core.md. ("Upgrade" alone would be
// worse -- it is a substring of "Upgrade to Plus" and would match both.)
//
// NOT wrapped in OfflineDisabledWrap, deliberately: this is a navigation, not a write.
// Client-side routing works offline, and the gate belongs on the checkout button it leads to.
// Greying this out would be the hand-rolled `disabled={!online}` the mechanism table forbids.
export default function PlanBadge() {
  const { account } = useAuth();
  const plan = account?.plan;
  const goPlus = useGoPlus();
  const { isOwner } = useAccountAccess();

  // Both pills lead to Plan & billing, which is the owner's alone (RoleGate). A client or assistant
  // gets no badge rather than a link to a screen that is not theirs.
  if (!isOwner || !isKnownPlan(plan)) {
    return null;
  }

  if (plan === 'FREE') {
    // In an app with no store to sell through there is nowhere it may lead (billing channel
    // 'none'), so a Free household's header simply carries no badge -- the same render-nothing a
    // household with an unknown plan gets.
    if (!goPlus) return null;

    // No hairline override here, unlike the Plus pill below: .plan-badge--upgrade is
    // `background: transparent`, so it sits on the header's own theme-following ground and the
    // default --brand-mark-hairline is already correct in both schemes. Only a ground that stays
    // light in BOTH needs the explicit value.
    //
    // size 14 matches the Plus pill exactly, so the badge does not resize when a household upgrades
    // -- HuddleMark's height is round(size * 115/129), i.e. 12px at 14, the same box the outline
    // star occupied at size 12. HuddleMark is aria-hidden, so it never touches the "Go Plus"
    // accessible name below.
    return (
      <Link
        to="/app/billing"
        className="pressable plan-badge plan-badge--upgrade"
        aria-label="Go Plus"
      >
        <HuddleMark size={14} />
        Go Plus
      </Link>
    );
  }

  // ⚠️ THE TIER IS NAMED FROM planCopy, NOT HARDCODED. This read "Plus" for every paid plan, so a
  // trainer who had just paid for Pro was told by their own header that they were on Plus -- while
  // the billing screen one tap away said Pro. The pill is the one place in the app that names the
  // tier on every screen, which is exactly why it must not be the one place that guesses it.
  // planCopy is the same map BillingTab and the marketing pricing table read, so the three cannot
  // disagree, and it returns null for a tier this bundle predates (resilience.md axis D) -- which
  // falls into the same render-nothing case as an unknown plan below, deliberately: a paid
  // household mislabelled with the wrong tier's name is the failure this component exists to avoid.
  //
  // A link to /app/billing, same as "Go Plus" above -- it used to be a static span on the reasoning
  // that the account menu's "Plan & billing" item already goes there and a paying member has nothing
  // to DO here. That held while this was quiet chrome; now that it's a deliberately prominent,
  // branded badge, a tap that goes nowhere reads as broken rather than as "nothing to do".
  // "Plus" is a substring of "Profile" (UserMenu's first item) and of "Upgrade to Plus"
  // (FreeSummary's button), and "Pro" is a substring of "Profile" too, but neither shares this
  // control's ROLE -- Playwright/RTL role queries filter by role before matching name, and a Free
  // household never sees this link at all (Free and paid are mutually exclusive), so there is no
  // state in which two same-named links coexist.
  //
  // The same mark the Free pill now carries -- what changes between the two states is the pill, not
  // the glyph. It's already proven legible this small: public/icon.svg is the same four circles
  // rendered as the browser tab favicon. HuddleMark is aria-hidden and no text was split into
  // spans, so getByText('Plus', { exact: true }) is unmoved.
  //
  // hairline pinned to the light value: this pill's own background is a fixed light gradient
  // regardless of theme (see .plan-badge--plus's comment), so it is the one caller whose ground
  // does not follow the user's setting. HuddleMark's default --brand-mark-hairline goes
  // transparent in dark mode -- correct on a dark card, but here it would erase the outline
  // from a cream circle still sitting on a near-white pill and dissolve it.
  //
  // NOT wrapped in OfflineDisabledWrap, same reasoning as "Go Plus": this is a navigation, not a
  // write, and client-side routing works offline.
  const name = planCopy(plan)?.name;
  if (!name) {
    return null;
  }

  return (
    <Link to="/app/billing" className="pressable plan-badge plan-badge--plus" aria-label={name}>
      <HuddleMark size={14} hairline="#bdb6af" />
      {name}
    </Link>
  );
}
