import { useState } from 'react';
import { Link } from 'react-router-dom';
import PlusUpsell from './PlusUpsell';
import HistoryWindowModal from './HistoryWindowModal';
import { earlierWorkouts, fullHistorySentence, windowHeading, windowLabel } from './historyWindowCopy';
import { HelpButton } from './ChartHelp';
import { IconChevronRight } from './icons';
import { useBillingChannel } from '../../hooks/useBillingChannel';
import { planIncludes } from '../../utils/planFeatures';

// "There is more here than you can see." The one way History, PRs and Trends say so, so all three
// read in the same voice and none of them can drift into being pushier than the others.
//
// Three shapes, one gate (hiddenCount). Nate picked the first two together, 2026-12-26: the box came
// before people's own workouts on all three tabs.
//   HistoryWindowHeading  a list's heading, "Last 90 days · 22 earlier workouts". No offer in it: tapping
//                         it explains. On every tab with something to show, so none looks complete.
//   HistoryWindowEnding   the offer, once, after History's last workout, where the earlier ones would be.
//   the default           the box, for an empty screen and a routine's report, inside other cards. It
//                         composes PlusUpsell, which owns what an inline upgrade prompt looks like.
//
// THREE FAIL-CLOSED GATES, and any one of them silences this entirely:
//   1. the plan includes    -- via planIncludes, so UNKNOWN counts as included, not just Plus. An
//      FULL_HISTORY            auth snapshot written before billing shipped carries no plan, and
//                              one written by a newer build may name a tier this bundle has never
//                              heard of; showing a household that already pays a notice about what
//                              they cannot see is the worst outcome available here. Absence is the
//                              safe default, exactly as PlanBadge and PlusUpsell already argue.
//   2. no server answer yet -- `historyWindow` is null until the request returns, and "not asked"
//                              must never render as "nothing hidden" or vice versa.
//   3. hiddenSessions === 0 -- nothing is hidden, so there is nothing to say. This is what keeps
//                              the app silent for the majority of Free households: someone in
//                              their first weeks sees no change on any tab.
//
// It is NOT a connectivity branch and must not become one. One code path in every mode; what varies
// while degraded is the CONTENT of the warmed cache, never the code. Offline with a warmed entry it
// renders identically; offline with no entry it renders nothing, the same as before the first
// answer arrives online. Nothing here belongs on resilience.md's register.
//
// Not dismissible, deliberately. For a long-tenured Free household the statement stays true, so it
// stays on screen -- which is why it is one line rather than a card. A dismiss would need a new
// persisted per-person field, with the hydrate-path hazard every one of those carries.
function hiddenCount(plan, historyWindow) {
  return planIncludes(plan, 'FULL_HISTORY') ? 0 : (historyWindow?.hiddenSessions ?? 0);
}

// `period`: what the content under it covers, when that is not the window (Trends' 4 and 12 weeks).
export function HistoryWindowHeading({ plan, historyWindow, period }) {
  const [explaining, setExplaining] = useState(false);
  const hidden = hiddenCount(plan, historyWindow);
  if (hidden === 0) return null;

  return (
    <>
      <button type="button" className="window-heading pressable" aria-haspopup="dialog" onClick={() => setExplaining(true)}>
        <span className="window-heading-period">{period ?? windowHeading(historyWindow.windowStart)}</span>{' '}
        <span className="window-heading-earlier">
          {earlierWorkouts(hidden)}
          <IconChevronRight size={16} />
        </span>
      </button>
      {explaining && <HistoryWindowModal historyWindow={historyWindow} onClose={() => setExplaining(false)} />}
    </>
  );
}

// The caller draws it only under a whole, unfiltered list: the count is of every earlier workout, not of
// the ones a search would match.
export function HistoryWindowEnding({ plan, historyWindow }) {
  // 'none' = the App Store app outside the US storefront: the fact stays, the way to buy goes (PlusUpsell).
  const channel = useBillingChannel();
  const hidden = hiddenCount(plan, historyWindow);
  if (hidden === 0) return null;

  return (
    <section className="window-ending" aria-label="Earlier workouts">
      <div className="window-ending-card">
        <h2 className="window-ending-title">
          {earlierWorkouts(hidden)} {hidden === 1 ? 'is' : 'are'} saved
        </h2>
        <p className="window-ending-body">
          You&rsquo;ve reached the end of {windowLabel(historyWindow.windowStart)}. Plus opens the rest, back to your
          first workout.
        </p>
        {channel !== 'none' && (
          <Link to="/app/billing" className="window-ending-link pressable">
            See Plus
          </Link>
        )}
      </div>
    </section>
  );
}

export default function HistoryWindowNotice({ plan, historyWindow, lead }) {
  const [explaining, setExplaining] = useState(false);

  const hidden = hiddenCount(plan, historyWindow);
  if (hidden === 0) return null;

  return (
    <div style={wrapStyle}>
      <PlusUpsell
        plan={plan}
        action={
          // The info affordance lives ON the notice rather than as a separate badge in the app
          // chrome. A bare alert icon with no context is a puzzle the person has to solve, and
          // .app-chrome is one contiguous sticky box whose contents are load-bearing -- adding to
          // it has broken pointer handling across unrelated screens before.
          // The same "?" as every other one in the app (ChartHelp's HelpButton). Its explanation is
          // richer than a ChartHelp `help` object holds, so it opens HistoryWindowModal instead.
          <HelpButton label="About your full history" expanded={explaining} onClick={() => setExplaining(true)} />
        }
      >
        {/* No mark here, deliberately. The convention is that it leads a phrase NAMING the product
            (the header pill, BillingTab's "Huddle Plus", the explainer's benefits block); this
            sentence names the person's own data, and its only "Plus" is inside the "See Plus" control
            label, where a four-colour glyph would be clutter. A mark on a sentence that does not say
            Plus is decoration, and decoration is how a quiet inline note starts reading as an ad --
            which is the one thing PlusUpsell exists to prevent. */}
        {lead ? `${lead} ` : ''}
        {fullHistorySentence(hidden)}
      </PlusUpsell>

      {explaining && (
        <HistoryWindowModal historyWindow={historyWindow} onClose={() => setExplaining(false)} />
      )}
    </div>
  );
}

const wrapStyle = { marginBottom: 'var(--space-4)' };

// --color-muted rather than the accent: the "See Plus" link sitting beside it is this box's call to
// action, and two competing accents in one small notice is how something calm starts reading as an
// advertisement. 44px square is the touch-target floor -- the app is used on an iPad mid-workout.
