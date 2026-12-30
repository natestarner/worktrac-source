import { createContext, useContext, useEffect, useRef } from 'react';

export const SheetHistoryContext = createContext(null);

// The browser's Back calls `close` instead of leaving the page (lib/sheetHistory.js), while `open`. For anything that
// opens over a page: Modal has it, so a sheet made of one needs nothing more. It does what the X does. With no
// `close` (a sheet that can't be closed just now) Back closes nothing.
export function useBackCloses(close, open = true) {
  const history = useContext(SheetHistoryContext);
  const closeRef = useRef(close);
  const closable = Boolean(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => (open ? history?.opened(closeRef) : undefined), [open, history]);
  useEffect(() => history?.check(), [closable, history]);
}
