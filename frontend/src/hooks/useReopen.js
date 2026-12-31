import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// A sheet somebody left through a Plus lock (components/shared/PlusLock.jsx) opens again, as it was, when they come
// back to the page it was on: by Back, or at the end of an upgrade. `reopen` is on that page's own history entry,
// and is taken off as the sheet opens, so closing it is the end of it and a reload doesn't bring it back.
export function useReopen(sheet, open) {
  const location = useLocation();
  const navigate = useNavigate();
  const left = location.state?.reopen;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (left?.sheet !== sheet) return;
    openRef.current(left);
    const { reopen: _, ...rest } = location.state;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: rest });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per thing left open
  }, [left, sheet]);
}
