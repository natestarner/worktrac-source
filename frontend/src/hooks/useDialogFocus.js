import { useEffect, useRef } from 'react';
import { installFocusTrap } from '../lib/focusTrap';
import { useBackCloses } from './useBackCloses';

// The keyboard for a full-screen moment that isn't a Modal: focus goes in, Tab stays in, Escape and the browser's Back leave, and focus goes
// back to what opened it, or to the page if that has gone. It lands on the dialog itself (tabIndex -1), which reads its
// name out: on a button, coming from typing a code or from a payment page, the browser would ring that button.
export function useDialogFocus(ref, onEscape) {
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  useBackCloses(onEscape);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    const opener = document.activeElement;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      escapeRef.current();
    };
    dialog.addEventListener('keydown', onKeyDown);
    const removeTrap = installFocusTrap(dialog);
    dialog.focus({ preventScroll: true });
    return () => {
      dialog.removeEventListener('keydown', onKeyDown);
      removeTrap();
      const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : document.getElementById('main-content');
      back?.focus({ preventScroll: true });
    };
  }, [ref]);
}
