import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { useOfflinePin } from '../../hooks/useOfflinePin';
import { useOutboxCount, getUnsyncedWriteCount, useStuckCount } from '../../hooks/useOutboxCount';
import { useOutboxItems, discardOutboxItem } from '../../hooks/useOutboxItems';
import { useJustSynced } from '../../hooks/useJustSynced';
import { useOfflineRecoveryHeartbeat } from '../../hooks/useOfflineRecoveryHeartbeat';
import { useUI } from '../../context/UIContext';
import { unpinOffline } from '../../lib/offlineMode';
import { discardChanges, staysQueued } from '../../lib/offlineSetEdits';
import { waitingIn } from '../../lib/outboxPersistence';
import { probeReachability } from '../../lib/reachabilityProbe';
import Button from './Button';
import OutboxModal from './OutboxModal';
import { IconCheck } from './icons';

// The top-level offline signal, so the user is never in doubt about which mode they're in. While
// offline it names exactly how many entered changes are safely queued ("N changes waiting to
// sync") -- the reassurance that nothing is lost. While online it stays out of the way, except to
// briefly announce writes still draining after a reconnect, and then to confirm once they have
// landed. Renders nothing when online with an empty outbox and nothing recently drained.
//
// That last beat is the point of `useJustSynced`: this banner used to communicate success purely
// by ABSENCE -- it counted "3 changes waiting to sync" and then silently unmounted, so the single
// moment the app keeps its central promise was the one moment it said nothing.
export default function OfflineBanner() {
  const online = useOnlineStatus();
  const pinned = useOfflinePin();
  const queued = useOutboxCount();
  const stuck = useStuckCount();
  const justSynced = useJustSynced(online, queued);
  // While Offline mode is on, the heartbeat says when the server answers again. It is said HERE,
  // beside "Go back online": a second green banner ("Looks like you're back online", with its own
  // Resume syncing) stood under this one and both showed at once (Duet loop 5, round 2).
  const reachableAgain = useOfflineRecoveryHeartbeat();
  const [showOutbox, setShowOutbox] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);

  // The heartbeat reaching the server after a failed check is the newer answer.
  useEffect(() => {
    if (reachableAgain) setCheckFailed(false);
  }, [reachableAgain]);

  if (online && queued === 0 && !justSynced) return null;

  // Every other state in this banner is an ongoing condition; this one is a completed event, so it
  // takes the check rather than the pulseless status dot.
  const caughtUp = online && queued === 0;
  // Nothing left is on its way: "Syncing…" stood for good over a change the server will never take.
  const allStuck = online && stuck > 0 && stuck === queued;

  // One word or three for the state. While pinned it is also where the two answers about the connection
  // go, in place of "Offline": the heartbeat's "it's back", and a failed "Go back online".
  let state = 'Offline';
  if (caughtUp) state = 'All caught up';
  else if (online) state = <>Syncing&hellip;</>;
  else if (pinned && checkFailed) state = 'Still no signal';
  else if (pinned && reachableAgain) state = <>Signal&rsquo;s back</>;
  const tone = caughtUp || (pinned && reachableAgain && !checkFailed) ? ' status-bar-dot--good' : '';

  // Only leaves offline mode once the server actually answers -- never on a hopeful guess. Every
  // queued write is durable regardless of mode (see outboxPersistence.js), so there is no adverse
  // effect even if the probe passes but the connection is still genuinely bad: nothing is lost,
  // nothing errors destructively, and the write just keeps retrying/visible until it truly syncs.
  // That's what makes it safe to NOT auto-fall-back into offline mode if things go wrong afterward.
  async function handleGoBackOnline() {
    setCheckFailed(false);
    const reachable = await probeReachability();
    if (reachable) unpinOffline();
    else setCheckFailed(true);
  }

  return (
    <>
      {/* ⚠️ ALWAYS ONE LINE, the same height in every state (Nate, 2026-12-26): it was up to three on a
          phone, and grew and shrank as its message changed, moving everything under it and "Go back online"
          itself just as it was tapped. So no state may add a line, and the longer sentence ("they'll send
          once you're back online") is in the list the count opens (OutboxModal). */}
      <div role="status" aria-live="polite" className="status-bar">
        {caughtUp ? (
          <IconCheck size={14} className="status-bar-check" aria-hidden="true" />
        ) : (
          <span className={`status-bar-dot${tone}`} aria-hidden="true" />
        )}
        <span className="status-bar-text">
          {!allStuck && <b>{state}</b>}
          {!online && queued === 0 && state === 'Offline' && <span className="status-bar-more">Saved on this device</span>}
          {queued > 0 && (
            <button
              type="button"
              className={`status-bar-count${online ? '' : ' status-bar-count--dot'}`}
              onClick={() => setShowOutbox(true)}
              aria-haspopup="dialog"
              aria-label={allStuck ? undefined : queued === 1 ? '1 change waiting to sync' : `${queued} changes waiting to sync`}
            >
              {allStuck ? `${stuck} couldn’t be saved` : `${queued} waiting`}
            </button>
          )}
        </span>
        {pinned && (
          <Button onClick={handleGoBackOnline} className="status-bar-action">
            Go back online
          </Button>
        )}
      </div>
      {showOutbox && <OutboxModalContainer online={online} onClose={() => setShowOutbox(false)} />}
    </>
  );
}

// Split out so useOutboxItems (which needs AuthContext + the exercise catalog to resolve
// names) only mounts -- and only runs -- once the user actually opens the detail view, not on
// every render of the banner itself.
//
// It also owns the two destructive actions, keeping OutboxModal itself presentational. Both close
// this modal before opening the confirm, matching ExerciseDetail's handleRequestDelete: ConfirmDialog
// is itself a Modal, and Modal installs a focus trap, so stacking two is a trap over a trap with no
// coherent answer for what Escape closes.
function OutboxModalContainer({ online, onClose }) {
  const queryClient = useQueryClient();
  const { openConfirm } = useUI();
  const items = useOutboxItems();

  function handleDiscard(item) {
    onClose();
    openConfirm(
      `${item.personName}${item.exerciseName ? `, ${item.exerciseName}` : ''}: ${item.detail}. ${item.sets > 0 ? `The ${item.sets === 1 ? 'set' : `${item.sets} sets`} you logged on it ${item.sets === 1 ? 'goes' : 'go'} too. ` : ''}It won't be sent, and it can't be recovered.`,
      () => discardOutboxItem(queryClient, item.id),
      { title: 'Discard this change?', confirmLabel: 'Discard' },
    );
  }

  function handleClearAll() {
    onClose();
    // getUnsyncedWriteCount, NOT the banner's display count -- the same choice UserMenu's logout
    // guard makes, and for the same reason: this discards the outbox, so a write still on the wire
    // (which the display predicate deliberately hides so a fast online write can't flash the
    // banner) is exactly one this action strips of its retry. See useOutboxCount.js.
    // The end of a workout still on its way stays (offlineSetEdits.js#staysQueued), and isn't counted.
    const staying = waitingIn(queryClient).filter(staysQueued).length;
    const atRisk = Math.max(0, getUnsyncedWriteCount(queryClient) - staying);
    // Zero at risk with a non-empty list is a real state, not an edge case: it means everything
    // showing is already undeliverable (a definitive rejection, or a dependency that is gone), so
    // "discard 0 changes" would be both wrong and alarming. Say what is actually true instead.
    const title =
      atRisk === 0
        ? 'Clear the sync list?'
        : `Discard ${atRisk === 1 ? '1 unsynced change' : `${atRisk} unsynced changes`}?`;
    const message =
      atRisk === 0
        ? "Nothing in it is still waiting to reach the server, so this only removes changes that can't be sent."
        : `${atRisk === 1 ? "It won't be sent, and it can't" : "They won't be sent, and they can't"} be recovered.${staying > 0 ? ' A workout you ended stays ended.' : ''}`;
    openConfirm(
      message,
      () => {
        // Out of the queue, off this device (else the next reload restores everything) and off the set lists.
        discardChanges(queryClient, waitingIn(queryClient).filter((m) => !staysQueued(m)));
      },
      { title, confirmLabel: atRisk === 0 ? 'Clear' : 'Discard' },
    );
  }

  return <OutboxModal items={items} online={online} onDiscard={handleDiscard} onClearAll={handleClearAll} onClose={onClose} />;
}
