import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import IconButton from './IconButton';
import { IconClose } from './icons';
import { useBackCloses } from '../../hooks/useBackCloses';
import { FOCUSABLE, installFocusTrap } from '../../lib/focusTrap';
import { trackVisibleViewport } from '../../lib/visibleViewport';

// Generic overlay shell reused by every modal (Add Person, Add/Edit Exercise, Routine
// form, Past Session, Edit Set, Setup Field Editor, End Workout Confirm).
//
// A modal NEVER closes on a backdrop tap. The exits are the header's X, the footer's
// Cancel/submit, Escape and the browser's Back -- all of them deliberate. This app is used one-handed on an
// iPad mid-set, where a stray thumb on the scrim used to discard a half-built routine or an
// unsaved note with no confirmation and no undo.
//
// `onClose` is the single dismissal callback and drives the header X, Escape and the browser's Back. Every
// modal must pass it (or a footer button that closes it), or it cannot be closed at all.
//
// Escape is deliberately kept even though the backdrop is gone: this dialog installs a focus
// trap, so without Escape a keyboard user has no way out at all.
//
// Rendered through a portal onto document.body. Without that, a modal is subject to the
// stacking context of whatever it happens to be declared inside -- and .app-chrome is
// position:sticky with a z-index, so a modal opened from the person bar (which sits inside
// that chrome for a household of two or more) would be trapped beneath later siblings no
// matter what z-index it asked for. The portal
// makes placement in the tree irrelevant, which is also why PersonPillBar no longer needs
// to render AddPersonModal outside its own sticky wrapper.
// FOCUSABLE itself now lives in lib/focusTrap.js, shared with the onboarding tour's card -- see
// that module's header comment. Same set minus the header's X -- see the autofocus note below for
// why it is excluded there but not from the Tab cycle.
const FOCUSABLE_NOT_CLOSE = FOCUSABLE.split(', ')
  .map((selector) => `${selector}:not([data-modal-close])`)
  .join(', ');

// `initialFocus` picks where focus lands on open:
//   'first'  (default) -- the first real control, so a keyboard user starts on the name field,
//             the note box or the first stepper rather than at the top of the page. A descendant
//             marked `data-autofocus` wins over DOM order.
//   'dialog' -- the dialog container itself. For a modal whose first control is a SEGMENTED input
//             (<input type="date"> / type="time">), where focusing it makes the browser highlight
//             the active segment: the month reads as a stray selected number the moment the modal
//             appears, which looks like a rendering fault rather than a focused field.
// Focusing the dialog is not a downgrade -- the WAI-ARIA dialog pattern lists it as an accepted
// landing spot (that is what tabIndex={-1} on the panel is for), the title is announced, and Tab
// still reaches every control. Prefer it only where the first control is segmented; everywhere
// else landing on a real field is the better keyboard experience.
export default function Modal({
  width = 320,
  onClose,
  title,
  children,
  align = 'center',
  labelledBy,
  initialFocus = 'first',
}) {
  const dialogRef = useRef(null);
  const scrimRef = useRef(null);
  const restoreFocusRef = useRef(null);
  const titleId = useId();
  // onClose is read through a ref, NOT listed as an effect dependency. Callers pass an inline
  // arrow, so its identity changes on every render of the parent -- and with it in the dep array
  // the whole effect tore down and re-ran on each keystroke, re-running the initial autofocus and
  // yanking the caret out of whatever field you were typing in. That's what made the Customize
  // Exercise modal's focus jump from the note box to the tag input and back.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useBackCloses(onClose);

  useEffect(() => {
    restoreFocusRef.current = document.activeElement;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    // Move focus into the dialog on open, preferring its first real control so a keyboard
    // or screen-reader user lands somewhere useful rather than at the top of the page.
    // The header's X is skipped here -- it is first in DOM order, so without the exclusion
    // it would steal the focus that belongs to the name field / note box / first stepper.
    // It stays in the Tab cycle below; it just isn't where focus lands on open.
    // Runs exactly once, on open -- see the ref note above. `initialFocus` is read rather than
    // depended on for the same reason: this effect is mount-only, and its value at mount is
    // exactly the one that matters.
    // A child may name its own landing spot with `data-autofocus` -- the date picker's grid does,
    // because the WAI-ARIA date-picker pattern lands on the selected (or today's) DAY, and the
    // first control in DOM order there is "Previous month". A child's own mount effect cannot do
    // this itself: children's effects run before this one, which would immediately move focus off
    // whatever the child chose.
    const first =
      initialFocus === 'dialog' ? null : dialog.querySelector('[data-autofocus]') || dialog.querySelector(FOCUSABLE_NOT_CLOSE);
    (first || dialog).focus({ preventScroll: true });

    function onKeyDown(event) {
      if (event.key === 'Escape' && onCloseRef.current) {
        event.stopPropagation();
        onCloseRef.current();
      }
    }
    dialog.addEventListener('keydown', onKeyDown);
    // Without this, tabbing past the last control walks into the page behind the scrim, where
    // everything is visually obscured but still reachable. See lib/focusTrap.js.
    const uninstallFocusTrap = installFocusTrap(dialog);

    return () => {
      dialog.removeEventListener('keydown', onKeyDown);
      uninstallFocusTrap();
      // Return focus to whatever opened the modal, so keyboard position isn't lost. If that control
      // has gone (End workout removes the bar its button was in; deleting a person closes the sheet
      // under "Remove Sam?"), focus would fall to <body>, so it goes to the page's main content
      // instead -- the skip link's target, the standard fallback (1.5 test pass).
      const opener = restoreFocusRef.current;
      const target = opener instanceof HTMLElement && opener.isConnected ? opener : document.getElementById('main-content');
      target?.focus({ preventScroll: true });
    };
    // Mount/unmount only. Adding onClose here is the bug described above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isSheet = align === 'bottom';

  // ⚠️ A centred dialog is centred ONCE, when it opens, and then HELD -- never re-centred when the
  // space around it changes. Re-centring is what made dialogs jump when the keyboard opened on
  // iPhone and iPad: the scrim follows the visible viewport (below), so when the keyboard took the
  // bottom of the screen (in the App Store app the whole WebView shrinks, `Keyboard.resize:
  // "native"`) the centre moved up and the panel leapt by half the keyboard's height, under the
  // finger that had just tapped a field (New exercise, New routine, ...). Content growing inside a
  // centred panel (an error line, a list opening) moved its top the same way, by half the growth.
  //
  // So the first layout is the ordinary centred one; before it paints, the panel's top is measured
  // (`restTop`) and the scrim switches to top-anchoring at exactly that offset -- the same pixels, so
  // nothing visible changes. From then on the top moves only when the panel no longer fits below it
  // (the keyboard came up over it, or it grew), only as far as it has to, never above the status
  // bar, and as one transition rather than a jump (`heldPaddingTop`). When the keyboard goes, it
  // eases back. A sheet (`align="bottom"`) is anchored to the bottom already and is left alone.
  const [restTop, setRestTop] = useState(null);
  // The panel's natural (uncapped) height: header + content + its 1px border top and bottom. The
  // panel itself can't be measured for this, because once capped its box stops growing.
  const [panelHeight, setPanelHeight] = useState(0);
  // The transition goes on only after the held position has painted, so the switch from centred
  // to held (identical pixels) is never itself animated.
  const [holdSettled, setHoldSettled] = useState(false);
  const headerRef = useRef(null);
  const contentRef = useRef(null);

  // The keyboard: this dialog's scrim follows the part of the screen it leaves visible, published
  // onto the scrim itself (lib/visibleViewport.js). Only while a dialog is open -- nothing else reads
  // it. A layout effect declared BEFORE the rest-position measurement below, so a dialog opened with
  // the keyboard already up is sized to it before that measurement and before the first paint.
  useLayoutEffect(() => trackVisibleViewport(scrimRef.current), []);

  useLayoutEffect(() => {
    if (isSheet || restTop !== null) return;
    const panel = dialogRef.current;
    if (!panel) return;
    setPanelHeight((headerRef.current?.offsetHeight ?? 0) + (contentRef.current?.offsetHeight ?? 0) + 2);
    // offsetTop, not getBoundingClientRect: the entrance animation's transform would skew the
    // latter, and it is the layout box the held padding has to reproduce.
    setRestTop(panel.offsetTop);
  }, [isSheet, restTop]);

  useEffect(() => {
    if (isSheet) return undefined;
    const measure = () =>
      setPanelHeight((headerRef.current?.offsetHeight ?? 0) + (contentRef.current?.offsetHeight ?? 0) + 2);
    let observer;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      if (headerRef.current) observer.observe(headerRef.current);
      if (contentRef.current) observer.observe(contentRef.current);
    }
    let frame = requestAnimationFrame(() => setHoldSettled(true));
    // A rotation is a new screen, not a keyboard: centre again for it. The keyboard never changes
    // the width, so this cannot undo the hold.
    let lastWidth = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      setHoldSettled(false);
      setRestTop(null);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setHoldSettled(true));
    };
    window.addEventListener('resize', onResize);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [isSheet]);

  const holding = !isSheet && restTop !== null;
  // Where a held panel's top sits: at rest, unless the panel would no longer fit between there and
  // the bottom of what is visible (minus the scrim's bottom inset); then just high enough that it
  // does; and never above the top inset, which clears the status bar in the App Store app. The
  // scrim's height IS the visible viewport, so this follows the keyboard with no listener of its own.
  const heldPaddingTop =
    `max(var(--space-6), calc(var(--safe-top) + var(--space-3)), ` +
    `min(${restTop ?? 0}px, calc(var(--visible-viewport-height, 100vh) - ${panelHeight}px - var(--space-6))))`;

  // One derivation, used by BOTH the header's own conditional and the content wrapper's top
  // padding below -- those two must never disagree about whether a header is on screen, or a
  // headerless modal gets the shrunken header-gap inset instead of its own.
  const hasHeader = Boolean(title || onClose);

  return createPortal(
    <div
      ref={scrimRef}
      // The page behind doesn't scroll while this is in it: index.css's `body:has([data-scroll-lock])`.
      // A rule, not an effect that saves and restores, so stacked dialogs closing in any order
      // cannot leave the page locked.
      data-scroll-lock=""
      // No onClick: the backdrop is inert on purpose. See the header comment.
      style={{
        position: 'fixed',
        // The VISIBLE part of the screen, not the whole layout viewport: on an iPhone the keyboard
        // covers the bottom of the layout viewport without shrinking it, and Safari then pans the
        // view to the focused field. Sized to `inset: 0`, the panel sat partly under the keyboard
        // and the pan pushed its header and first fields off the top of the screen, where nothing
        // could scroll them back (the page behind is locked). lib/visibleViewport.js publishes these
        // two values onto this element (the effect above); without them (jsdom, no visualViewport)
        // this is exactly `inset: 0`.
        left: 0,
        right: 0,
        top: 'var(--visible-viewport-top, 0px)',
        height: 'var(--visible-viewport-height, 100%)',
        background: 'var(--color-scrim)',
        display: 'flex',
        // Centred for the first layout only; held at that spot from then on (see `restTop` above).
        alignItems: isSheet ? 'flex-end' : holding ? 'flex-start' : 'center',
        justifyContent: 'center',
        zIndex: 100,
        // Longhands, never the `padding` shorthand: the top is the held position and changes on its
        // own, and React mishandles a shorthand beside one of its longhands across re-renders.
        paddingTop: isSheet ? 0 : holding ? heldPaddingTop : 'var(--space-6)',
        paddingRight: isSheet ? 0 : 'var(--space-6)',
        paddingBottom: isSheet ? 0 : 'var(--space-6)',
        paddingLeft: isSheet ? 0 : 'var(--space-6)',
        // The one movement a held dialog may make (the keyboard covering it, or it outgrowing the
        // space), as a single glide. Reduced motion collapses it with every other transition.
        transition: holding && holdSettled ? 'padding-top var(--dur-slow) var(--ease-out)' : undefined,
        animation: 'modalScrimIn var(--dur-base) var(--ease-out)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy || (title ? titleId : undefined)}
        tabIndex={-1}
        ref={dialogRef}
        // lib/visibleViewport.js reveals a focused field by scrolling THIS element, clear of the
        // header marked below.
        data-modal-panel=""
        // .modal-panel (index.css) carries the height cap: 80% of the VISIBLE viewport (dvh), with
        // vh as the fallback, and never taller than the scrim (which follows the keyboard). A bare
        // 80vh is 80% of iOS Safari's LARGEST viewport (toolbars hidden), so with the toolbars
        // showing a bottom sheet could reach past the top of the screen, taking its sticky header
        // and the X with it.
        className="modal-panel"
        style={{
          background: 'var(--color-dialog-surface)',
          // In light mode the dimmed scrim is far lighter than --color-surface, so the modal
          // edge reads clearly without help. In dark mode --color-surface is close enough to
          // the scrim-darkened backdrop that the two become indistinguishable -- the same
          // border every card elsewhere already uses fixes it in both themes at once.
          border: '1px solid var(--color-dialog-border)',
          borderRadius: isSheet ? 'var(--radius-xl) var(--radius-xl) 0 0' : 'var(--radius-xl)',
          // No padding here -- the header and the content wrapper below each own their own
          // padding instead. See the comment on the header for why that split matters.
          boxShadow: 'var(--shadow-4), var(--elevation-hairline)',
          // `width` means the same thing in both alignments -- "at most this wide" -- it is only
          // reached from opposite directions. A centred dialog is that width and shrinks on a
          // narrow phone; a sheet fills the viewport and stops growing at it, so it stays
          // full-bleed on a phone (where a bottom sheet should meet both edges) without
          // stretching into a 1400px-wide band of controls on a desktop monitor.
          width: isSheet ? '100%' : width,
          maxWidth: isSheet ? width : '100%',
          // No maxHeight here: .modal-panel owns the cap (see the className above). An inline one
          // would override the class.
          overflowY: 'auto',
          // A scroll that reaches the panel's end stops there, instead of carrying on into the
          // locked page behind it (which iOS would otherwise rubber-band).
          overscrollBehavior: 'contain',
          outline: 'none',
          // A sheet slides; a dialog rises and settles. A scaling sheet reads as a dialog
          // that missed its anchor.
          animation: `${isSheet ? 'modalSheetIn' : 'modalDialogIn'} var(--dur-slow) var(--ease-out)`,
        }}
      >
        {hasHeader && (
          // Sticky, not static: the panel has a maxHeight and its own scrollbar, and the
          // routine form is genuinely taller than that. A close button that scrolls out of
          // reach is what would make "the backdrop no longer closes this" feel like a trap.
          //
          // The header owns its own padding rather than bleeding under the panel's via negative
          // margins (the previous approach). A sticky element's "stuck" offset is resolved from
          // its MARGIN box against the scroll container's padding edge -- once stuck (which here
          // is immediately, since the header's resting position already satisfies `top: 0`), that
          // discards a negative top margin's bleed for painting, while the space reserved for the
          // next sibling is still based on the original, bled static position. The mismatch
          // (space-6 minus space-4 = 8px) silently clipped the top border of the first field in
          // every modal that had one -- the panel having zero padding of its own removes the
          // negative margin, and the conflict, entirely.
          //
          // Its own bottom padding is deliberately small (space-3, just internal breathing room)
          // rather than the full visual gap to the first field. `position: sticky` + a z-index
          // gives this header an elevated stacking context that paints ABOVE ordinary flow
          // content regardless of DOM order -- so if the header's box and the next field's box
          // shared an exact boundary (0px gap), any sub-pixel rounding in a real, GPU-rasterized
          // browser (invisible in a downscaled screenshot, very visible zoomed in on a real
          // screen) could paint a hairline of the header over the field's top border. The rest of
          // the gap lives on the plain, non-positioned wrapper below instead, which the header
          // can never paint over no matter how that rounds.
          <div
            ref={headerRef}
            data-modal-header=""
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 1,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: title ? 'space-between' : 'flex-end',
              gap: 'var(--space-3)',
              background: 'var(--color-dialog-surface)',
              padding: 'var(--space-6) var(--space-6) var(--space-2)',
            }}
          >
            {title && (
              <h2
                id={titleId}
                style={{
                  margin: 0,
                  fontSize: 'var(--text-xl)',
                  fontWeight: 'var(--weight-bold)',
                  color: 'var(--color-text)',
                  minWidth: 0,
                  // A title often carries a name someone typed (an exercise, a routine): one long
                  // unbroken word wraps here, never pushing the X out of the dialog (Duet, 2026-12-18).
                  overflowWrap: 'anywhere',
                }}
              >
                {title}
              </h2>
            )}
            {onClose && <IconButton icon={IconClose} label="Close" onClick={onClose} data-modal-close="" style={{ marginTop: -4, marginRight: -8 }} />}
          </div>
        )}
        <div
          ref={contentRef}
          style={{
            // Plain flow content, un-elevated, so it is immune to the stacking-context paintover
            // described above -- which is why the header->content gap is still mostly HERE rather
            // than on the header's own bottom padding. That part of the 2026-08-10 fix is intact.
            //
            // What changed is the SIZE, not the structure. With a header the gap was space-3 + a
            // full space-6 = 36px of padding, measuring ~40px from the title's box to the first
            // field across every modal (add-person, routine, past-workout alike) -- enough that
            // the title read as detached from the content it introduces. It is now space-2 +
            // space-4 = 24px, and the wrapper still owns two thirds of it.
            //
            // Conditional because this padding does DOUBLE DUTY: with a header it is the gap, but
            // with no header it is the panel's own top inset, where space-6 is correct and must
            // stay -- shrinking it unconditionally would leave a headerless modal with 16px on top
            // against 24px on its other three sides.
            // --modal-pad-bottom is named so a footer held at the panel's foot can cover it (.when-foot).
            '--modal-pad-bottom': isSheet ? 'calc(var(--space-6) + env(safe-area-inset-bottom))' : 'var(--space-6)',
            padding: `${hasHeader ? 'var(--space-4)' : 'var(--space-6)'} var(--space-6) var(--modal-pad-bottom)`,
          }}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
