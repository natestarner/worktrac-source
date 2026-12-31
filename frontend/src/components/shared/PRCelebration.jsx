import { useEffect, useLayoutEffect, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { useBackCloses } from '../../hooks/useBackCloses';
import { installFocusTrap } from '../../lib/focusTrap';
import { playMotion } from '../../lib/motion';
import { leadRecord } from '../../utils/prCard';
import HuddleMark from './HuddleMark';
import Button from './Button';
import NewPrCard from './NewPrCard';
import { PR_PACE, composePr } from './prMotions';
import { FIRST_SET_PACE, firstSetIn } from './huddleMotion';

// ## This overlay PERSISTS until it is dismissed
//
// It used to clear itself after 2800ms, so a record set while everyone was talking -- which is the
// normal case around one iPad -- was simply missed. See UIContext#showCelebration.
//
// A persistent full-screen scrim is an app-bricking shape if it can ever fail to close, so there
// are four independent exits, and none of them depends on the other three:
//
//   1. the footer button          3. a scrim tap
//   2. Escape                     4. a reload (this state is in memory only, never persisted)
//
// It is still deliberately NOT a `Modal`: eight e2e specs dismiss it with a scrim click, and
// frontend-core.md names that as the reason. A Modal never closes on a backdrop tap, which is
// right for a half-built routine and wrong for a congratulation.
//
// ## Headline copy is pinned
//
// The headline stays the literal string "New PR!" whether one record fell or three. ~18 e2e specs
// assert page.getByText('New PR!'), and Playwright's substring match is case-insensitive but still
// includes the "!" -- so "2 new PRs!" would match none of them. The differentiation lives in the
// rows, which is where it belongs anyway. The card under that headline is NewPrCard.jsx.
//
// ## One card on a person's very first set, then none until they come back
//
// A first workout beats nothing but itself, and "New PR!" on almost every set of it is how the
// celebration gets cheap. So an exercise raises no card in the first workout it is done in
// (ExerciseDetail#handleLogSet), and a person's very first set gets this one, once: `firstTime`. Same
// place, "Nice" and four exits, but quieter: plain rather than NewPrCard's dark keepsake, the Huddle
// mark, the set itself, why no more cards are coming today, no confetti, and a lighter haptic
// (UIContext#showCelebration). Words: Nate, 2026-12-27.
const SETTLE_MS = 500;

export default function PRCelebration() {
  const { celebration, dismissCelebration } = useUI();
  const panelRef = useRef(null);
  const scrimRef = useRef(null);
  const dismissRef = useRef(dismissCelebration);
  dismissRef.current = dismissCelebration;
  const open = !!celebration;
  useBackCloses(dismissCelebration, open);
  // It opens under a finger that may be tapping Log set twice, and the second tap closed it unseen.
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (celebration) openedAt.current = performance.now();
  }, [celebration]);
  const tapAway = (event) => {
    event.stopPropagation();
    if (event.detail && performance.now() - openedAt.current < SETTLE_MS) return;
    dismissCelebration();
  };

  // Escape, the focus trap, and moving focus INTO the panel. The trap only owns Tab/Shift+Tab
  // wraparound by design (lib/focusTrap.js), so Escape and autofocus are wired here -- the same
  // split Modal and ProductTour make. Reusing that module rather than forking a third copy of the
  // selector list is required by onboarding.md.
  useEffect(() => {
    if (!open) return undefined;
    const panel = panelRef.current;
    const previouslyFocused = document.activeElement;
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dismissRef.current();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    const removeTrap = panel ? installFocusTrap(panel) : undefined;
    // Focus the dismiss button, so a keyboard user's first Enter closes it and a screen reader
    // lands inside the dialog rather than behind it.
    panel?.querySelector('[data-dismiss]')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (removeTrap) removeTrap();
      // Restore focus to whatever raised it -- normally the "Log set" button, which is exactly
      // where a thumb wants to be for the next set.
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    };
  }, [open]);

  // How the record arrives (prMotions.js), measured and set up before the first paint. Decoration only: a card with
  // nothing to draw it from, or a device that can't, shows the finished card at once.
  useLayoutEffect(() => {
    const type = leadRecord(celebration?.prs ?? [])?.type;
    const { arrival, climb, firstTime } = celebration ?? {};
    if (firstTime) return playMotion((play) => firstSetIn(play, panelRef.current), { slower: FIRST_SET_PACE });
    if (!type || !arrival) return undefined;
    return playMotion((play) => composePr(play, scrimRef.current, { type, arrival, climb }), { slower: PR_PACE });
  }, [celebration]);

  if (!celebration) return null;

  const firstTime = !!celebration.firstTime;

  return (
    <div ref={scrimRef} className="celebration-scrim" onClick={tapAway}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        className={firstTime ? 'celebration-card' : 'celebration-card pr-card'}
        // ⚠️ NO stopPropagation HERE, deliberately. A tap anywhere -- scrim OR card -- dismisses,
        // which is both the behaviour this overlay has always had and what every existing caller
        // relies on: the e2e helpers and ~18 specs dismiss it with `getByText('New PR!').click()`,
        // and that text is the TITLE, inside this panel. Stopping the bubble here makes the card
        // inert and hangs every one of them on an intercepted click.
        //
        // It is also the right call on its own terms. A congratulation is not a form: there is
        // nothing to lose by dismissing it, so making the whole thing one big target is kinder
        // than demanding the button. (That argument is exactly why Modal points the other way and
        // never closes on a backdrop tap -- there, a stray thumb discards a half-built routine.)
        // NewPrCard's climb page is the one exception: a graph is there to be looked at.
        //
        // The footer button therefore fires dismissCelebration twice, once directly and once via
        // the bubble. That is harmless: it is an idempotent setState(null).
      >
        {firstTime ? <FirstTimeCard celebration={celebration} /> : <NewPrCard celebration={celebration} titleId={TITLE_ID} />}
        {/* The one deliberate exit. Escape and a scrim tap do the same thing; this is the one a
            thumb finds. "Nice" rather than "Close"/"Done" because Modal reserves the accessible
            name "Close" for its header X and no other control in a dialog may contain that
            string -- and because a congratulation should not be dismissed by a filing verb.
            On the dark card it is soft, never a solid orange block (Nate, 2026-12-26). */}
        {firstTime ? (
          <Button variant="primary" fullWidth onClick={tapAway} style={{ marginTop: 'var(--space-5)' }} data-dismiss>
            Nice
          </Button>
        ) : (
          <button type="button" className="pr-card-nice pressable" onClick={tapAway} data-dismiss>
            Nice
          </button>
        )}
      </div>
      {/* Where the confetti is thrown: over the card and the scrim alike, and never in the way of a tap. None for a
          first-ever set. */}
      {!firstTime && <div className="confetti-fall" aria-hidden="true" />}
    </div>
  );
}

const TITLE_ID = 'pr-celebration-title';

function FirstTimeCard({ celebration }) {
  const [mark] = celebration.prs || [];
  const name = celebration.personFirstName;
  return (
    <>
      <div className="celebration-mark">
        <HuddleMark size={40} />
      </div>
      <div id={TITLE_ID} className="celebration-title">
        {name ? `${name}’s first set in Huddle!` : 'Your first set in Huddle!'}
      </div>
      {mark && <div className="celebration-value">{mark.valueText}</div>}
      <div className="celebration-note">{celebration.exerciseName}</div>
      <p className="celebration-note celebration-note--last">
        {name
          ? `Today sets ${name}’s starting marks. Beat one next time, and there’ll be confetti.`
          : 'Today sets your starting marks. Beat one next time, and you’ll get the confetti.'}
      </p>
    </>
  );
}
