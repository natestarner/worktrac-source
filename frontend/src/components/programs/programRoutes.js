import { useNavigate } from 'react-router-dom';
import { useKeepPlace } from '../../hooks/useListScroll';
import { ROUTINES_PATH } from '../routines/routineRoutes';

// A program's own page, under Routines: that is the tab programs live on.
const PROGRAMS_PATH = `${ROUTINES_PATH}/program`;
const ADD_SUFFIX = '/add';

export function programPath(programId) {
  return `${PROGRAMS_PATH}/${encodeURIComponent(programId)}`;
}

// A shared one inside the app: the /p/:code link once signed in, and where an Explore card opens.
export function sharedProgramPath(code) {
  return `/app/shared/program/${encodeURIComponent(code)}`;
}

// Making or editing one (ProgramBuilder.jsx), and its second screen, where workouts are added.
export function programBuilderPath(programId) {
  return programId == null ? `${PROGRAMS_PATH}/new` : `${programPath(programId)}/edit`;
}

export function addWorkoutsPath(programId) {
  return `${programBuilderPath(programId)}${ADD_SUFFIX}`;
}

// What a path names: { programId, adding }, programId null for a new one, or null when it isn't the builder.
// Never throws, whatever was typed: it runs during render (routineRoutes.js#builderRouteFromPath).
export function programBuilderFromPath(pathname) {
  const match = /^\/app\/routines\/program\/(?:new|(\d+)\/edit)(\/add)?$/.exec(pathname ?? '');
  return match && { programId: match[1] == null ? null : Number(match[1]), adding: match[2] != null };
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
