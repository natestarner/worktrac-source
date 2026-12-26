import { useUI } from '../../context/UIContext';

// A short note at the top of the screen: "Copied Upper Pull to Ben", "Removed Jumping Jack · Undo".
//
// At the TOP, over the logo and the people, because everything a thumb is about to press is at the
// bottom: a routine's Start, the builder's Save, the tabs, the session bar. It used to float above
// those, and each new bar needed clearance of its own (it still covered Start; 2.4 regression, Dec 26).
// The note itself takes no taps (.toast), so what is under it still works; only its Undo does.
//
// Success and info look the same, the page's own surface: a confirmation's message says it, and a
// saturated green read as borrowed from another app. An error is tinted, because there the colour
// does real work.
export default function Toast() {
  const { toast, hideToast } = useUI();
  if (!toast) return null;

  const isError = toast.tone === 'error';

  return (
    <div
      // An error toast is the one tone that must interrupt a screen reader rather than
      // wait its turn; the others are confirmations of something the user just did.
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={`toast${isError ? ' toast--error' : ''}`}
    >
      {toast.message}
      {toast.action && (
        <button
          type="button"
          className="toast-action pressable"
          onClick={() => {
            toast.action.onClick();
            hideToast?.();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
