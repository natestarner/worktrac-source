import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useExercises } from '../../hooks/useExercises';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { useHistory } from '../../hooks/useHistory';
import { useOpensAtTop } from '../../hooks/useListScroll';
import { refreshRoutineLists, useRoutines } from '../../hooks/useRoutines';
import { createRoutine } from '../../api/routines';
import { queryKeys } from '../../api/queryKeys';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import Skeleton from '../shared/Skeleton';
import { IconClipboardList, IconPlay } from '../shared/icons';
import { LOG_PATH } from '../log/searchRoute';
import { PageBody } from './RoutinePage';
import { workoutAsRoutine } from './lastWorkout';
import { routineRequest } from './routineDraft';
import { routinePagePath } from './routineRoutes';
import { useOpenBuilder } from './useOpenBuilder';
import { useRoutineStart } from './useRoutineStart';
import { leftOutText } from './workoutDraft';

// "Do it again" (Nate, 2026-12-27): a workout already done, drawn as the routine it becomes. Start saves it as a
// routine and begins it, in one tap; Edit opens the builder with it, as "Save as a routine" does. Opened from the
// Log page's shelf (log/ReadyMadeShelf.jsx).
//
// Read from History as this device holds it, never a request of its own, so it opens offline and after a reload.
// Saving a routine needs a connection everywhere in the app (it can't be sent twice), so Start does here too, and
// says so under the button.
export default function DoItAgainPage() {
  const { sessionId } = useParams();
  const goBack = useGoBack(LOG_PATH);
  const { activePersonId } = useAppState();
  const { canWritePerson } = useAccountAccess();
  const { history, held, loading } = useHistory(activePersonId);
  const { exercises: catalog, loading: catalogLoading } = useExercises();
  const { routines } = useRoutines(activePersonId);
  const exerciseById = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);
  const session = history.find((s) => String(s.id) === sessionId);
  const made = session ? workoutAsRoutine(session, { exerciseOf: (id) => exerciseById.get(id), routines }) : null;
  useOpensAtTop(made != null);

  return (
    <div className="routine-page">
      <title>{`${made?.routine.name ?? 'Do it again'} · Huddle`}</title>
      <BackLink onClick={goBack}>&larr; Log</BackLink>
      {made ? (
        <>
          <PageBody
            routine={made.routine}
            exerciseById={exerciseById}
            notice={made.leftOut.length > 0 && <p className="routine-page-who">{leftOutText(made.leftOut)}</p>}
          />
          {canWritePerson(activePersonId) && <AgainBar draft={made.draft} routines={routines} personId={activePersonId} exerciseById={exerciseById} />}
        </>
      ) : loading || catalogLoading ? (
        <Card>
          <Skeleton width={200} height={22} style={{ marginBottom: 12 }} />
          <Skeleton width={160} height={14} style={{ marginBottom: 20 }} />
          <Skeleton width="100%" height={120} />
        </Card>
      ) : (
        <>
          <h1 className="sr-only">Do it again</h1>
          <EmptyState
            icon={IconClipboardList}
            title={held ? "This workout isn't here any more" : 'Your workouts need a connection the first time.'}
            body={held ? 'It may have been deleted.' : 'You can still log any exercise from the Log tab.'}
          />
        </>
      )}
    </div>
  );
}

// A new routine left in the builder, exactly as this page makes it.
function sameNewRoutine(left, draft) {
  if (!left || left.routineId != null || left.forProgram) return false;
  return JSON.stringify(routineRequest(left)) === JSON.stringify(routineRequest(draft));
}

function AgainBar({ draft, routines, personId, exerciseById }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { account, people } = useAuth();
  const { showToast } = useUI();
  const { openDraft } = useOpenBuilder(routines);
  const { routineDraft, clearRoutineDraft } = useAppState();
  const { startRoutine } = useRoutineStart();
  const { online, pending, run } = useGatedMutation();
  // Who is on screen with this page, nobody once it is left: the save can take seconds (as SharedRoutinePage's Add).
  const hereFor = useRef(null);
  useEffect(() => {
    hereFor.current = personId;
    return () => {
      hereFor.current = null;
    };
  }, [personId]);

  const start = run(
    async () => {
      const routine = await createRoutine(personId, routineRequest(draft, account?.defaultUnit, (id) => exerciseById.get(id)));
      // Edit, then Cancel, kept a draft of this very routine: saved now, it is no unsaved change. One they changed stays.
      if (sameNewRoutine(routineDraft, draft)) clearRoutineDraft();
      await refreshRoutineLists(queryClient);
      // If that refresh could not land, the routine the server answered with goes on top, where it is on the
      // server: a routine the list doesn't hold can't be run (as Add on a shared routine does).
      queryClient.setQueryData(queryKeys.routines(personId), (list) =>
        Array.isArray(list) && !list.some((r) => r.id === routine.id) ? [routine, ...list] : list,
      );
      if (hereFor.current !== personId) {
        // They went on to something else, or to someone else, while it saved: say so and leave them there, with
        // nothing begun.
        const name = (people ?? []).find((p) => p.id === personId)?.name;
        showToast(`Saved ${routine.name} to ${name ? `${name}'s` : 'your'} routines`);
        return;
      }
      showToast(`Saved ${routine.name} to your routines`);
      // Back from the first exercise is the routine's own page, never this one, whose Start would save it twice.
      navigate(routinePagePath(routine.id), { replace: true, state: { from: 'log' } });
      startRoutine(routine);
    },
    {
      offlineMessage: 'Saving a routine needs a connection.',
      errorMessage: "Couldn't save that routine. Try again.",
    },
  );

  return (
    <div className="routine-page-bar routine-page-bar--again">
      <div className="shared-routine-bar-buttons">
        <OfflineDisabledWrap message="Saving a routine needs a connection.">
          <Button variant="primary" onClick={() => start()} disabled={pending} aria-label={`Start ${draft.name}`} style={{ flex: 1 }}>
            <IconPlay size={16} />
            Start
          </Button>
        </OfflineDisabledWrap>
        <Button onClick={() => openDraft(draft)} disabled={pending} style={{ flex: 1 }}>
          Edit
        </Button>
      </div>
      {/* The words the button's own hover can't show on a phone, by the same condition (SharedRoutinePage's Add). */}
      <p className="shared-routine-bar-hint">
        {online ? 'Start saves it to your routines.' : 'Saving a routine needs a connection.'}
      </p>
    </div>
  );
}
