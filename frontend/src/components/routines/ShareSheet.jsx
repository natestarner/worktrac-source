import { useQueryClient } from '@tanstack/react-query';
import { shareRoutine, stopSharingRoutine } from '../../api/shared';
import { queryKeys } from '../../api/queryKeys';
import { useExercises } from '../../hooks/useExercises';
import { useSharedRoutine } from '../../hooks/useSharedRoutine';
import { carriesOwnVideo } from '../../utils/exerciseVideo';
import RoutineSteps from './RoutineSteps';
import ShareLinkSheet, { SharePreview, WithVideos } from './ShareLinkSheet';
import { routineFromShared } from './sharedRoutine';

const LINK = 'Anyone with the link sees this routine’s name, exercises, sets and reps, times and step notes. Not your history or weights.';

// One made before links carried sets and reps (V226) goes on showing what its sharer was told it would.
const OLDER_LINK =
  'Anyone with the link sees this routine’s name, exercises, times and step notes. This link is an older one, so it doesn’t show your sets and reps. For one that does, stop sharing, then share it again.';

// Share a routine by link: the sheet a program's Share opens too (ShareLinkSheet).
export default function ShareSheet({ routine, personId, onClose }) {
  const queryClient = useQueryClient();
  const { exercises } = useExercises();
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.routines(personId) });
  return (
    <ShareLinkSheet
      name={routine.name}
      thing="routine"
      onShare={async () => {
        const link = await shareRoutine(personId, routine.id);
        refresh();
        return link;
      }}
      onStop={async () => {
        await stopSharingRoutine(personId, routine.id);
        refresh();
      }}
      onClose={onClose}
      preview={(code) => <RoutinePreview code={code} />}
      visibility={(link) => (
        <WithVideos when={carriesOwnVideo(routine.exercises, exercises)}>{link?.targets === false ? OLDER_LINK : LINK}</WithVideos>
      )}
    />
  );
}

// Read from the link itself (GET /api/shared/{code}, the page anyone with it opens), so the sharer sees any
// step note before sending it (round 2: notes stay in shared links). Nothing here while it loads or if the
// read fails; the visibility line still says what goes.
//
// Drawn with the page's own steps (RoutineSteps), so the preview is a picture of the page and not a second
// telling of it. The rounds are in the steps' own heading.
function RoutinePreview({ code }) {
  const { routine: shared } = useSharedRoutine(code);
  if (!shared) return null;
  const { routine, exerciseById } = routineFromShared(shared);
  return (
    <SharePreview name={routine.name} sharedBy={shared.sharedBy}>
      <RoutineSteps routine={routine} exerciseById={exerciseById} shared="routine" />
    </SharePreview>
  );
}
