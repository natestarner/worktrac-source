import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';

// The week somebody opened from a program's list of weeks, on its own page and on a shared one. `home` is the week
// the page shows by itself (the one they are on), `whose` keeps one person's week off another's page.
//
// It is in the history entry, so a workout opened from it, or a reload, comes back to that week. The first week opened
// is a step of its own, so Back returns to the page as it was before it leaves the program (Nate, 2026-12-30: "does the
// browser navigation work as you would expect?"). Others take that step's place: Back never walks through each one.
export function useOpenWeek(whose, home) {
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  const location = useLocation();
  // `switchedTo` belongs to the entry a person switch made: on the week's own, Back would leave the program.
  const { openWeek, listScrollY, switchedTo: _switched, ...rest } = location.state ?? {};
  const opened = openWeek?.whose === whose ? openWeek.number : null;
  const here = `${location.pathname}${location.search}`;

  // Goes on the element around the weeks. A week tapped, or there after a reload, opens at its heading, or a program with
  // a photo and an introduction fills the screen with those and looks as if nothing happened. Back goes to where the tap
  // was. A frame later: on the way back the browser puts its own scroll in after the page is drawn.
  const weeks = useRef(null);
  const tapped = useRef(false);
  const shown = useRef(null);
  useEffect(() => {
    if (shown.current === opened) return undefined;
    const frame = requestAnimationFrame(() => {
      const back = !tapped.current && typeof listScrollY === 'number';
      shown.current = opened;
      tapped.current = false;
      if (back) window.scrollTo(0, listScrollY);
      else weeks.current?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each week shown
  }, [opened]);

  function open(number) {
    if (number === (opened ?? home)) return;
    if (number === home) {
      close();
      return;
    }
    tapped.current = true;
    if (opened == null) keepPlace();
    navigate(here, { replace: opened != null, state: { ...rest, openWeek: { whose, number } } });
  }

  // Back to the page's own week, for a tap that means to: at its heading, not down where the first tap was.
  function close() {
    if (opened == null) return;
    tapped.current = true;
    navigate(-1);
  }

  // On to `path` in this page's place, when there is nothing here to come Back to: the step a week made goes too.
  function leaveFor(path, state) {
    if (opened == null) {
      navigate(path, { replace: true, state });
      return;
    }
    const go = () => {
      window.scrollTo(0, 0);
      navigate(path, { replace: true, state });
    };
    window.addEventListener('popstate', () => requestAnimationFrame(go), { once: true });
    navigate(-1);
  }

  return { opened, open, close, weeks, leaveFor };
}
