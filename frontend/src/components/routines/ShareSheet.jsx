import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { shareRoutine, stopSharingRoutine } from '../../api/shared';
import { queryKeys } from '../../api/queryKeys';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useSharedRoutine } from '../../hooks/useSharedRoutine';
import { formatRestTime } from '../../utils/datetime';
import { isTimedRoutine, roundsLabel, UNTIL_DONE } from '../../utils/timedSteps';
import { copyText } from '../../lib/copyText';
import { canShareLink, shareLink } from '../../lib/native';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import Skeleton from '../shared/Skeleton';
import { IconCopy } from '../shared/icons';

// Share a routine by link (Duet loop 2): the link, Copy link, the system share sheet where there is
// one (the App Store app, Safari on a phone; Duet, F), what the link shows, and Stop sharing.
//
// Opening it turns the link on (POST .../share, idempotent: a routine already shared keeps its link),
// so the menu item that opens it is online-only like every routine write (OfflineDisabledWrap there).
// The link's URL comes from the server, never built here. A failure says so and offers Try again;
// nothing is queued (useGatedMutation). "Copied" is a line in the sheet, not a toast: Modal paints
// over toasts.
export default function ShareSheet({ routine, personId, onClose }) {
  const queryClient = useQueryClient();
  const { pending, run } = useGatedMutation();
  const [link, setLink] = useState(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState('');

  const refreshRoutines = () => queryClient.invalidateQueries({ queryKey: queryKeys.routines(personId) });

  const turnOn = run(
    async () => {
      setFailed(false);
      const result = await shareRoutine(personId, routine.id);
      setLink(result);
      refreshRoutines();
      return true;
    },
    {
      offlineMessage: 'Sharing a routine needs a connection.',
      errorMessage: "Couldn't make the link. Try again.",
      showServerMessage: true,
    },
  );

  useEffect(() => {
    let cancelled = false;
    turnOn().then((done) => {
      if (!cancelled && done === undefined) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
    // Once per opening: the sheet is mounted fresh each time the menu opens it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = run(
    async () => {
      await stopSharingRoutine(personId, routine.id);
      refreshRoutines();
      onClose('stopped');
    },
    {
      offlineMessage: 'Stopping sharing needs a connection.',
      errorMessage: "Couldn't stop sharing. Try again.",
      showServerMessage: true,
    },
  );

  // Copy link is always offered: where the Clipboard API is missing (plain http) copyText copies the
  // old way, and if that fails too the link is selected for the person to copy (round 1).
  const linkRef = useRef(null);
  const copy = async () => {
    if (await copyText(link.url)) {
      setNote('Link copied.');
      return;
    }
    const selection = typeof window !== 'undefined' ? window.getSelection?.() : null;
    if (selection && linkRef.current) {
      const range = document.createRange();
      range.selectNodeContents(linkRef.current);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    setNote("Couldn't copy. The link is selected: copy it from there.");
  };
  const share = async () => {
    try {
      await shareLink({ title: routine.name, url: link.url });
    } catch {
      setNote("Couldn't open sharing. Copy the link instead.");
    }
  };

  return (
    <Modal title={`Share ${routine.name}`} onClose={() => onClose()} align="bottom" width={480}>
      <div className="share-sheet">
        {!link && !failed && <Skeleton width="100%" height={44} />}
        {!link && failed && (
          <div className="share-sheet-failed">
            <p>The link isn't ready.</p>
            <Button onClick={() => turnOn().then((d) => d === undefined && setFailed(true))} disabled={pending}>
              Try again
            </Button>
          </div>
        )}
        {link && (
          <>
            <div className="share-sheet-link">
              <code ref={linkRef} aria-label="Routine link">
                {link.url}
              </code>
            </div>
            <div className="share-sheet-actions">
              {canShareLink() && (
                <Button variant="primary" onClick={share} style={{ flex: 1 }}>
                  Share
                </Button>
              )}
              <Button onClick={copy} style={{ flex: 1 }}>
                <IconCopy size={14} />
                <span style={{ marginLeft: 6 }}>Copy link</span>
              </Button>
            </div>
            <p className="share-sheet-note" role="status" aria-live="polite">
              {note}
            </p>
          </>
        )}
        {link && <SharePreview code={link.code} />}
        <p className="share-sheet-visibility">
          Anyone with the link sees this routine&rsquo;s name, exercises, times and step notes. Not your history or
          targets.
        </p>
        {link && (
          <Button variant="danger" onClick={stop} disabled={pending} className="share-sheet-stop">
            Stop sharing
          </Button>
        )}
      </div>
    </Modal>
  );
}

// What the link shows, read from the link itself (GET /api/shared/{code}, the page anyone with it
// opens), so the sharer sees any step note before sending it (round 2: notes stay in shared links).
// Nothing here while it loads or if the read fails; the visibility line above still says what goes.
function SharePreview({ code }) {
  const { routine: shared } = useSharedRoutine(code);
  if (!shared) return null;
  const timed = isTimedRoutine(shared);
  const rounds = roundsLabel(shared);
  return (
    <section className="share-preview" aria-label="What the link shows">
      <div className="share-preview-label">What the link shows</div>
      <div className="share-preview-name">{shared.name}</div>
      {rounds && <div className="share-preview-meta">{rounds}</div>}
      {/* The page's "Shared by" line, so the preview is what the link shows (Duet loop 3, S6). */}
      {shared.sharedBy && <div className="share-preview-meta">{`Shared by ${shared.sharedBy}`}</div>}
      <ol className="share-preview-steps">
        {(shared.exercises ?? []).map((step, i) => (
          <li key={i}>
            <span className="share-preview-step">
              {step.exerciseName}
              {timed && stepTime(step) && <span className="share-preview-time">{` · ${stepTime(step)}`}</span>}
            </span>
            {step.note && <span className="share-preview-note">{step.note}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function stepTime(step) {
  if (step.stepMode === UNTIL_DONE) return 'Until done';
  return step.durationSeconds > 0 ? formatRestTime(step.durationSeconds) : null;
}
