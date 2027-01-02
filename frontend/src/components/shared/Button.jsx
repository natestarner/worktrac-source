import { useCallback, useEffect, useRef, useState } from 'react';
import Spinner from './Spinner';

// The minimum time to keep showing the spinner once triggered, even if the underlying
// action resolves faster -- a sub-100ms flash reads as "did that even happen" almost as
// much as no feedback at all. Long enough to register consciously, short enough not to
// feel sluggish on an ordinary click.
const MIN_PENDING_MS = 400;

// Drop-in replacement for a raw <button> whose onClick performs an async action (an API
// call). While that promise is in flight the button ignores further clicks and shows a spinner
// in place of its label, so a slow request reads as "working" instead of "did that click
// even register" -- which otherwise invites a second click and a duplicate request.
//
// ⚠️ "Ignores clicks" is aria-disabled + a guard in handleClick, NOT the native `disabled`
// attribute. A focused button that becomes natively disabled drops the keyboard focus to <body>,
// outside any open Modal, and Modal hears Escape only on its own dialog: Copy to... stopped closing
// on Escape after its first press (1.5 test pass, 2026-11-28). And the label goes transparent, not
// `visibility: hidden`, which would also take the button's accessible name away while it saves.
// Playwright treats aria-disabled as disabled, so its clicks still wait the save out.
//
// `variant` and `size` map onto the .btn-* classes in index.css. They carry the
// hover/press/focus states an inline style object cannot express, so prefer them over
// passing colours through `style`. `style` still works and still wins, for the handful
// of one-off buttons that aren't part of the vocabulary yet.
//
//   primary       the one main action on a screen. At size="lg" it uses the brand
//                 accent; at sm/md it uses --color-accent-strong, because white on the
//                 brand orange is only 3.62:1 and needs AA Large to pass.
//   secondary     bordered surface. The default for anything that isn't THE action.
//   quiet         a gray fill, no border: Cancel in a pair of buttons (ConfirmDialog.jsx's
//                 cancelButtonStyle, as a class). Cancel looks like this everywhere.
//   ghost         accent-coloured text, no chrome. Inline/tertiary actions.
//   danger        destructive, text only. danger-solid when it needs to be a real button.
//   dark          soft charcoal, the brand card's own. The second strong button beside a primary one:
//                 the Log page's timer, Add and Save in Customize. Never black (Nate, 2026-12-26).
export default function Button({
  onClick,
  style,
  children,
  disabled,
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  className = '',
  busy = false, // working on something its click no longer waits for: a save that went on after a question
  ...rest
}) {
  const [waiting, setPending] = useState(false);
  const pending = waiting || busy;
  // What the click guard reads. State alone would let a second click in before the re-render that
  // marks the button pending (the native `disabled` this replaced had the same window).
  const pendingRef = useRef(false);
  const setPendingBoth = useCallback((value) => {
    pendingRef.current = value;
    setPending(value);
  }, []);
  // The MIN_PENDING_MS timer below outlives the click that started it by design, so it can also
  // outlive the COMPONENT -- tap a button whose action resolves quickly, navigate away inside the
  // remaining ~400ms, and it fires into a tree that is gone. React itself makes that a harmless
  // no-op, which is why it went unnoticed; what is not harmless is a timer firing after the whole
  // environment is torn down, where React's scheduler reaches for `window` and throws
  // `ReferenceError: window is not defined`. That surfaced as an intermittently red frontend-ci --
  // all 978 tests passing, one unhandled error, exit 1 -- attributed to whichever test file
  // happened to be running when the stray timer landed.
  const pendingTimerRef = useRef(null);
  // The click's promise can also SETTLE after the button is gone, which then set state or started a
  // fresh timer nothing would clear (frontend-ci, Dec 18: the same error from line 77's direct call).
  const unmountedRef = useRef(false);
  useEffect(() => {
    // Reset on mount too: StrictMode mounts, unmounts and mounts again in development.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      clearTimeout(pendingTimerRef.current);
    };
  }, []);

  const handleClick = useCallback(
    (event) => {
      if (!onClick) return;
      if (pendingRef.current || busy) {
        event.preventDefault();
        return;
      }
      const result = onClick(event);
      if (result && typeof result.then === 'function') {
        setPendingBoth(true);
        const startedAt = Date.now();
        const stopPending = () => {
          if (unmountedRef.current) return;
          const remaining = MIN_PENDING_MS - (Date.now() - startedAt);
          if (remaining > 0) pendingTimerRef.current = setTimeout(() => setPendingBoth(false), remaining);
          else setPendingBoth(false);
        };
        // Swallow a rejection here -- callers (e.g. a mutation's onError) are responsible for
        // any user-facing error handling; this is only tracking pending state, not consuming
        // the result, and letting the rejection go unhandled would otherwise surface as a
        // console warning on top of whatever the caller already reported.
        result.finally(stopPending).catch(() => {});
      }
    },
    [onClick, busy, setPendingBoth],
  );

  const classes = ['btn', `btn-${variant}`, `btn-${size}`, fullWidth && 'btn-full', 'pressable', className]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      {...rest}
      className={classes}
      onClick={handleClick}
      disabled={disabled}
      aria-disabled={pending || rest['aria-disabled'] || undefined}
      aria-busy={pending || undefined}
      style={style}
    >
      {/* Transparent while pending, so the label keeps the button's accessible name. Never an
          explicit `visibility: visible` on this child: it overrides a hidden ancestor, so every
          button label showed through a `visibility: hidden` parent -- "End workout" floated over
          the page with the SessionBar hidden (2026-11-27). */}
      <span style={{ opacity: pending ? 0 : undefined, display: 'inherit', alignItems: 'inherit', gap: 'inherit' }}>
        {children}
      </span>
      {pending && (
        <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Spinner color="currentColor" />
        </span>
      )}
    </button>
  );
}
