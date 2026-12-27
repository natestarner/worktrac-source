import { useEffect, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { installFocusTrap } from '../../lib/focusTrap';
import HuddleMark from './HuddleMark';
import Button from './Button';
import NewPrCard, { FallingConfetti } from './NewPrCard';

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
// ## A first-ever set is a baseline, not a record
//
// The first set of any exercise beats nothing, so it technically takes every record at once.
// Claiming PRs for it is how the celebration gets cheap -- a new person's first workout used to pop
// "New PR!" on almost every set. `firstTime` keeps the same place, "Nice" and four exits but is a
// quieter card: plain rather than NewPrCard's dark keepsake, the Huddle mark, the headline
// "First <exercise>" ("Sam's first <exercise>" when the household has 2+ people), one row -- the
// set itself, captioned "Your starting mark" -- a line saying what beating it means, no confetti,
// and a lighter haptic (UIContext#showCelebration).
//
// The caller only sets `firstTime` when the server has CONFIRMED this person never logged the
// exercise (prDetection.js#isCertainFirstEver); when it cannot be sure, the full "New PR!" shows
// instead. Only the first set ever is quiet -- the next set that beats it is a full "New PR!",
// even in the same workout. The "New PR!" headline above stays pinned for every other case.
export default function PRCelebration() {
  const { celebration, dismissCelebration } = useUI();
  const panelRef = useRef(null);
  const dismissRef = useRef(dismissCelebration);
  dismissRef.current = dismissCelebration;
  const open = !!celebration;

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

  if (!celebration) return null;

  const firstTime = !!celebration.firstTime;

  return (
    <div className="celebration-scrim" onClick={dismissCelebration}>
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
          <Button variant="primary" fullWidth onClick={dismissCelebration} style={{ marginTop: 'var(--space-5)' }} data-dismiss>
            Nice
          </Button>
        ) : (
          <button type="button" className="pr-card-nice pressable" onClick={dismissCelebration} data-dismiss>
            Nice
          </button>
        )}
      </div>
      {/* Over the card and the scrim alike, and never in the way of a tap. None for a first-ever set. */}
      {!firstTime && <FallingConfetti />}
    </div>
  );
}

const TITLE_ID = 'pr-celebration-title';

function FirstTimeCard({ celebration }) {
  const [mark] = celebration.prs || [];
  return (
    <>
      <div className="celebration-mark">
        <HuddleMark size={40} />
      </div>
      {/* It already names the exercise; saying it twice reads as a stutter. */}
      <div id={TITLE_ID} className="celebration-title">
        {celebration.personFirstName
          ? `${celebration.personFirstName}’s first ${celebration.exerciseName}`
          : `First ${celebration.exerciseName}`}
      </div>
      {/* No record symbol on a starting mark: it is not a record yet. */}
      {mark && (
        <>
          <div className="celebration-value">{mark.valueText}</div>
          <div className="celebration-note">{mark.caption}</div>
        </>
      )}
      <div className="celebration-note celebration-note--last">Beat it and it’s a new PR.</div>
    </>
  );
}
