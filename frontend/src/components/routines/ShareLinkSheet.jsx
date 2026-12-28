import { useEffect, useRef, useState } from 'react';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { copyText } from '../../lib/copyText';
import { canShareLink, shareLink } from '../../lib/native';
import { capitalize } from '../../utils/accountVocab';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import Skeleton from '../shared/Skeleton';
import { IconCopy } from '../shared/icons';

// Share something by link (Duet loop 2), a routine (ShareSheet) or a program (ShareProgramSheet): the link, Copy
// link, the system share sheet where there is one (the App Store app, Safari on a phone; Duet, F), what the link
// shows, and Stop sharing.
//
// Opening it turns the link on (`onShare`, idempotent: something already shared keeps its link),
// so the menu item that opens it is online-only like every routine write (OfflineDisabledWrap there).
// The link's URL comes from the server, never built here. A failure says so and offers Try again;
// nothing is queued (useGatedMutation). "Copied" is a line in the sheet, not a toast: Modal paints
// over toasts.
//
// `preview(code)`: what the link shows, so the sharer sees it before sending it (SharePreview). `visibility`: the
// line that says what goes with it, and what doesn't, or a function of the link.
export default function ShareLinkSheet({ name, thing, onShare, onStop, onClose, preview, visibility }) {
  const { pending, run } = useGatedMutation();
  const [link, setLink] = useState(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState('');

  const turnOn = run(
    async () => {
      setFailed(false);
      setLink(await onShare());
      return true;
    },
    {
      offlineMessage: `Sharing a ${thing} needs a connection.`,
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
      await onStop();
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
      await shareLink({ title: name, url: link.url });
    } catch {
      setNote("Couldn't open sharing. Copy the link instead.");
    }
  };

  return (
    <Modal title={`Share ${name}`} onClose={() => onClose()} align="bottom" width={480}>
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
              <code ref={linkRef} aria-label={`${capitalize(thing)} link`}>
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
        {link && preview(link.code)}
        <p className="share-sheet-visibility">{typeof visibility === 'function' ? visibility(link) : visibility}</p>
        {link && (
          <Button variant="danger" onClick={stop} disabled={pending} className="share-sheet-stop">
            Stop sharing
          </Button>
        )}
      </div>
    </Modal>
  );
}

// What goes with the link, and the one thing the preview doesn't show: a video only comes with adding it.
export function WithVideos({ when, children }) {
  return (
    <>
      {children}
      {when && <strong> People who add it get your how-to videos too.</strong>}
    </>
  );
}

// The top of what a link shows: its name and the page's "Shared by" line (Duet loop 3, S6).
export function SharePreview({ name, sharedBy, children }) {
  return (
    <section className="share-preview" aria-label="What the link shows">
      <div className="share-preview-label">What the link shows</div>
      <div className="share-preview-name">{name}</div>
      {sharedBy && <div className="share-preview-meta">{`Shared by ${sharedBy}`}</div>}
      {children}
    </section>
  );
}
