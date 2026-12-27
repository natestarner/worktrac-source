import { useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';
import { routinePagePath } from './routineRoutes';

// Opening a routine's page from a list (the Routines tab, the Log page's "Start a routine"), and
// coming back to the same place in that list (Duet, loop 1: "back keeps list position"; hooks/useListScroll.js).
// `from` names the list for the page's back link ("← My routines" or "← Log").
export function useOpenRoutinePage(from) {
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  return (routineId) => {
    keepPlace();
    navigate(routinePagePath(routineId), { state: { from } });
  };
}
