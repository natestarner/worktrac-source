import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { possessive } from '../../utils/routineUpdate';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import Skeleton from '../shared/Skeleton';
import { Drawing } from './RoutineDrawings';

// "Pat S. updated this routine · See what changed ›", on a copy whose original has changed since: a routine's
// (RoutineUpdate) and a program's (ProgramUpdate). Never a push, and nothing changes until the person says so.
export function UpdateLine({ sourceName, name, thing, onOpen }) {
  return (
    <button
      type="button"
      className="routine-update-line pressable"
      onClick={onOpen}
      aria-label={`${sourceName} updated ${name}. See what changed`}
    >
      <span className="routine-update-line-who">{`${sourceName} updated this ${thing}`}</span>
      <span className="routine-update-line-see">See what changed&nbsp;&rsaquo;</span>
    </button>
  );
}

// What changed, then Keep mine or Update my copy.
//
// The list is a read: held on this device it shows in every mode, and never read here it says it needs
// a connection (keyed on the read's state, resilience.md's register). Both answers are online-only
// writes (useGatedMutation): the server matches the steps and checks the version the person was
// shown, so a list that changed under them is read again rather than taken unseen.
//
// `inUse`: this device is in the middle of it, so Update waits. Its steps would change under the workout.
//
// What the caller has: how to read the changes (`queryKey`, `read`) and put them in words (`groupsOf`, `kept`,
// and `warning` for changes of the person's own that go), and the two answers, `onTake` and `onKeep`, which are
// given the version the person was shown. `onSaved` refreshes the lists behind the sheet.
export function UpdateSheet({ name, sourceName, thing, personId, queryKey, read, groupsOf, warning, kept, inUse, onTake, onKeep, onSaved, onClose }) {
  const { showToast } = useUI();
  const { pending, run } = useGatedMutation({ showServerMessage: true });
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey,
    queryFn: read,
    // Read again on every opening: the creator may have changed it since. What is held shows meanwhile.
    staleTime: 0,
    // Not shared anymore: that is the answer, and asking again can't change it now.
    retry: (count, error) => error?.status !== 404 && count < 2,
  });
  const gone = query.error?.status === 404;
  const update = gone ? null : (query.data ?? null);
  const who = sourceName ?? 'The creator';

  const finish = async (message) => {
    await onSaved();
    showToast(message);
    onClose();
    return true;
  };
  const take = run(
    async () => {
      await onTake(update.version);
      return finish(`Updated to ${possessive(who)} latest. Your weights stayed.`);
    },
    { offlineMessage: `Updating a ${thing} needs a connection.`, errorMessage: "Couldn't update your copy. Try again." },
  );
  const keep = run(
    async (message) => {
      await onKeep(update.version);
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

  const groups = groupsOf(update);
  const same = update != null && groups.length === 0;

  return (
    <Modal title={`${who} updated ${name}`} onClose={onClose} align="bottom" width={480}>
      <div className="routine-update">
        {gone && <p>{`${who} isn't sharing this ${thing} anymore, so there is nothing to update. Your copy stays as it is.`}</p>}
        {!update && !gone && query.isLoading && !query.isPaused && <Skeleton width="100%" height={120} />}
        {!update && !gone && (query.isPaused || query.isError) && (
          <>
            <p>Seeing what changed needs a connection.</p>
            <Button onClick={() => query.refetch()}>Try again</Button>
          </>
        )}
        {same && <p>Your copy already matches it.</p>}
        {update && !same && warning(update, who) && <p className="routine-update-warning">{warning(update, who)}</p>}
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
          <p className="routine-update-kept">{kept}</p>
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
            <OfflineDisabledWrap message={`Updating a ${thing} needs a connection.`}>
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
