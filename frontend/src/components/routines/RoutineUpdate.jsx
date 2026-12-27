import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dismissRoutineUpdate, getRoutineUpdate, takeRoutineUpdate } from '../../api/shared';
import { queryKeys } from '../../api/queryKeys';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { refreshExerciseLists } from '../../hooks/useExercises';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { updateGroups } from '../../utils/routineUpdate';
import { isTimedRoutine } from '../../utils/timedSteps';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import Skeleton from '../shared/Skeleton';
import { Drawing } from './RoutineDrawings';

// "Pat S. updated this routine · See what changed ›", on the card and the page of a copy whose original
// has changed since (RoutineDto.updateAvailable: the server's answer, true only for whoever may change
// the copy and only while the original is still shared). Never a push, and nothing changes until the
// person says so. A list cached before the field existed has none, which is no line.
export default function RoutineUpdateLine({ routine, personId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {routine.updateAvailable === true && (
        <button
          type="button"
          className="routine-update-line pressable"
          onClick={() => setOpen(true)}
          aria-label={`${routine.sourceName} updated ${routine.name}. See what changed`}
        >
          <span className="routine-update-line-who">{`${routine.sourceName} updated this routine`}</span>
          <span className="routine-update-line-see">See what changed&nbsp;&rsaquo;</span>
        </button>
      )}
      {open && <RoutineUpdateSheet routine={routine} personId={personId} onClose={() => setOpen(false)} />}
    </>
  );
}

// What changed, then Keep mine or Update my copy.
//
// The list is a read: held on this device it shows in every mode, and never read here it says it needs
// a connection (keyed on the read's state, resilience.md's register). Both answers are online-only
// writes (useGatedMutation): the server matches the steps and checks the version the person was
// shown, so a list that changed under them is read again rather than taken unseen.
//
// Update waits while this device is playing the routine: its steps would change under the workout.
export function RoutineUpdateSheet({ routine, personId, onClose }) {
  const queryClient = useQueryClient();
  const { showToast } = useUI();
  const { activeRoutinesByPerson } = useAppState();
  const { run: playing } = useTimedPlay();
  const { pending, run } = useGatedMutation({ showServerMessage: true });
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey: queryKeys.routineUpdate(personId, routine.id),
    queryFn: () => getRoutineUpdate(personId, routine.id),
    // Read again on every opening: the creator may have changed it since. What is held shows meanwhile.
    staleTime: 0,
    // Not shared anymore: that is the answer, and asking again can't change it now.
    retry: (count, error) => error?.status !== 404 && count < 2,
  });
  const gone = query.error?.status === 404;
  const update = gone ? null : (query.data ?? null);
  const who = routine.sourceName ?? 'The creator';

  const inUse =
    String(playing?.routineId) === String(routine.id) ||
    Object.values(activeRoutinesByPerson ?? {}).some((r) => String(r.routineId) === String(routine.id));

  const finish = async (message) => {
    await refreshRoutineLists(queryClient);
    showToast(message);
    onClose();
    return true;
  };
  const take = run(
    async () => {
      await takeRoutineUpdate(personId, routine.id, update.version);
      await refreshExerciseLists(queryClient, personId);
      return finish(`Updated to ${possessive(who)} latest. Your weights stayed.`);
    },
    { offlineMessage: 'Updating a routine needs a connection.', errorMessage: "Couldn't update your copy. Try again." },
  );
  const keep = run(
    async (message) => {
      await dismissRoutineUpdate(personId, routine.id, update.version);
      return finish(message);
    },
    { offlineMessage: 'This needs a connection.', errorMessage: "Couldn't save that. Try again." },
  );
  // The sheet covers the toast a failure shows, so it says so itself, and reads the list again in case
  // the reason is that the original has moved on.
  const answer = (write) => async () => {
    setNote('');
    const shown = update.version;
    if (await write()) return;
    const { data } = await query.refetch();
    setNote(
      data && data.version !== shown
        ? `${who} has just changed it again. This is the latest.`
        : "That didn't go through. Try again.",
    );
  };

  const groups = updateGroups(update, isTimedRoutine(routine));
  const same = update != null && groups.length === 0;

  return (
    <Modal title={`${who} updated ${routine.name}`} onClose={onClose} align="bottom" width={480}>
      <div className="routine-update">
        {gone && <p>{`${who} isn't sharing this routine anymore, so there is nothing to update. Your copy stays as it is.`}</p>}
        {!update && !gone && query.isLoading && !query.isPaused && <Skeleton width="100%" height={120} />}
        {!update && !gone && (query.isPaused || query.isError) && (
          <>
            <p>Seeing what changed needs a connection.</p>
            <Button onClick={() => query.refetch()}>Try again</Button>
          </>
        )}
        {same && <p>Your copy already matches it.</p>}
        {update?.edited && !same && (
          <p className="routine-update-warning">
            You&rsquo;ve changed this copy. Updating replaces your changes with {possessive(who)} version. The name you
            gave it stays.
          </p>
        )}
        {groups.map((group) => (
          <section key={group.kind} className={`routine-update-group--${group.kind}`} aria-label={group.label}>
            <h3 className="routine-update-label">{group.label}</h3>
            <ul className="routine-update-list">
              {group.rows.map((row, i) => (
                <li key={i}>
                  {row.exercise && (
                    <span aria-hidden="true">
                      <Drawing item={row} exercise={{ name: row.name, imageKey: row.imageKey }} />
                    </span>
                  )}
                  <span className="routine-update-text">
                    <span className="routine-update-name">{row.name}</span>
                    {row.details.map((detail) => (
                      <span key={detail} className="routine-update-detail">
                        {detail}
                      </span>
                    ))}
                  </span>
                  {SIGNS[group.kind] && (
                    <span className="routine-update-sign" aria-hidden="true">
                      {SIGNS[group.kind]}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length > 0 && (
          <p className="routine-update-kept">
            Your exercises, weights and reps stay on the steps you keep, and your past workouts don&rsquo;t change.
          </p>
        )}
        {inUse && groups.length > 0 && <p>Update waits until the workout is finished.</p>}
        <p className="routine-update-status" role="status" aria-live="polite">
          {note}
        </p>
        {same && (
          <OfflineDisabledWrap message="This needs a connection.">
            <Button variant="primary" onClick={answer(() => keep('Your copy is up to date.'))} disabled={pending}>
              OK
            </Button>
          </OfflineDisabledWrap>
        )}
        {groups.length > 0 && (
          <div className="routine-update-actions">
            <OfflineDisabledWrap message="This needs a connection.">
              <ReadOnlyWrap personId={personId}>
                <Button
                  onClick={answer(() => keep(`Kept yours. You'll see it again if ${who} changes it.`))}
                  disabled={pending}
                >
                  Keep mine
                </Button>
              </ReadOnlyWrap>
            </OfflineDisabledWrap>
            <OfflineDisabledWrap message="Updating a routine needs a connection.">
              <ReadOnlyWrap personId={personId}>
                <Button variant="primary" onClick={answer(take)} disabled={pending || inUse}>
                  Update my copy
                </Button>
              </ReadOnlyWrap>
            </OfflineDisabledWrap>
          </div>
        )}
      </div>
    </Modal>
  );
}

const SIGNS = { added: '+', removed: '\u2212' };

function possessive(name) {
  return `${name}\u2019s`;
}
