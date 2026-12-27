import { useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';
import { ROUTINES_PATH } from '../routines/routineRoutes';

// A program's own page, under Routines: that is the tab programs live on.
export function programPath(programId) {
  return `${ROUTINES_PATH}/program/${encodeURIComponent(programId)}`;
}

// Opens it from the Log page or the Routines tab (`from`, for its back link), and Back comes back to the same
// place there (routinePageNav.js, the same for a routine).
export function useOpenProgram(from) {
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();
  return (programId) => {
    keepPlace();
    navigate(programPath(programId), { state: { from } });
  };
}
