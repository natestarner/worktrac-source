import { useLayoutEffect, useRef, useState } from 'react';

// The picker (or the how-to video's form, OwnExerciseVideoForm) takes the dialog over rather than stacking a second one on it: two scrims and two focus
// traps. The form underneath stays mounted and hidden, so everything typed is still there, and the
// panel's scroll position and the focus come back to the row that opened the picker.
export function usePicturePicking() {
  const [picking, setPicking] = useState(false);
  const rowRef = useRef(null);
  const formScroll = useRef(null);

  useLayoutEffect(() => {
    if (formScroll.current === null) return;
    const panel = rowRef.current?.closest('.modal-panel');
    if (picking) {
      if (panel) panel.scrollTop = 0;
      return;
    }
    if (panel) panel.scrollTop = formScroll.current;
    formScroll.current = null;
    rowRef.current?.focus({ preventScroll: true });
  }, [picking]);

  return {
    picking,
    rowRef,
    openPicker: () => {
      formScroll.current = rowRef.current?.closest('.modal-panel')?.scrollTop ?? 0;
      setPicking(true);
    },
    closePicker: () => setPicking(false),
  };
}
