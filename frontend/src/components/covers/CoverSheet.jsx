import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { addCover, frameCover, removeCover } from '../../api/covers';
import { queryKeys } from '../../api/queryKeys';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { refreshProgramLists } from '../../hooks/usePrograms';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { CoverPhotoError, coverFromFile } from '../../lib/coverUpload';
import { clampFraming, framingFor, looksSoft } from '../../utils/coverPhoto';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import CoverFramer, { ZoomSlider } from './CoverFramer';

const OFFLINE = 'Changing a cover photo needs a connection.';
const START = { x: 0.5, y: 0.5, zoom: 1 };

// A creator's cover photo (Nate, December 28): choose one, move and zoom it, save. One framing for its Explore
// card and its page, so what is moved here IS the card (`card`, a render function given the picture to put in it).
//
// The whole photo is sent and kept; only the framing changes when it is moved later (utils/coverPhoto.js).
export default function CoverSheet({ kind, id, personId, cover, card, onClose }) {
  const queryClient = useQueryClient();
  const { openConfirm, showToast } = useUI();
  const [error, setError] = useState(null);
  const { pending, run } = useGatedMutation({ offlineMessage: OFFLINE, showServerMessage: true, onError: setError });
  const [picked, setPicked] = useState(null); // { blob, url, width, height }: chosen here and not saved yet
  const [framing, setFraming] = useState(() => framingFor(cover));
  const [opening, setOpening] = useState(false);
  const input = useRef(null);
  useEffect(() => () => picked && URL.revokeObjectURL(picked.url), [picked]);

  const photo = picked ?? (cover && { url: cover.large, width: cover.width, height: cover.height });
  const ratio = photo && photo.width / photo.height;
  // Not while it is being saved: what is sent is what was there when Save was pressed.
  const move = (next) => !pending && setFraming(clampFraming(next, ratio));

  async function choose(file) {
    if (!file) return;
    setError(null);
    setOpening(true);
    try {
      const made = await coverFromFile(file);
      setPicked({ ...made, url: URL.createObjectURL(made.blob) });
      setFraming(START);
    } catch (e) {
      setError(e instanceof CoverPhotoError ? e.message : 'We couldn’t open that photo. Try another one.');
    } finally {
      setOpening(false);
    }
  }

  const finish = async (words) => {
    await Promise.all([
      kind === 'programs' ? refreshProgramLists(queryClient) : refreshRoutineLists(queryClient),
      queryClient.invalidateQueries({ queryKey: queryKeys.gallery() }),
    ]);
    showToast(words);
    onClose();
  };
  const save = run(
    async () => {
      setError(null);
      if (picked) await addCover(personId, kind, id, picked.blob, framing);
      else await frameCover(personId, kind, id, framing);
      await finish('Cover photo saved');
    },
    { errorMessage: 'Couldn’t save that photo. Try again.' },
  );
  const remove = run(
    async () => {
      await removeCover(personId, kind, id);
      await finish('Cover photo removed');
    },
    { errorMessage: 'Couldn’t remove that photo. Try again.' },
  );

  function onRemove() {
    setError(null);
    if (picked) {
      setPicked(null);
      setFraming(framingFor(cover));
      return;
    }
    openConfirm('Its card goes back to the exercises. Anyone who added it already keeps the photo.', remove, {
      title: 'Remove cover photo?',
      confirmLabel: 'Remove',
    });
  }

  const pick = () => input.current.click();
  return (
    <Modal title="Cover photo" onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="Choose a photo"
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = ''; // so the same photo can be chosen again
        }}
      />
      {photo ? (
        <>
          {card(<CoverFramer key={photo.url} photo={photo} framing={framing} onChange={move} onUnreadable={() => setError('This photo can’t be shown right now. Try again in a moment.')} />)}
          <ZoomSlider framing={framing} onChange={move} disabled={pending} />
          <div className="cover-sheet-actions">
            <Button variant="ghost" onClick={() => move({ ...framing, x: 0.5, y: 0.5 })} disabled={pending}>Center</Button>
            <Button variant="ghost" onClick={pick} disabled={opening || pending}>Replace</Button>
            <Button variant="danger" onClick={onRemove} disabled={pending}>Remove</Button>
          </div>
          <p className="cover-sheet-note">
            {looksSoft(framing.zoom, photo.width, photo.height)
              ? 'Zoomed in this far, it may look soft on a big screen.'
              : 'This is how it looks in Explore and at the top of its page.'}
          </p>
        </>
      ) : (
        <>
          {card(null)}
          <p className="cover-sheet-note">Until you add a photo, it shows the exercises.</p>
        </>
      )}
      <div className="cover-sheet-foot">
        {error && <p className="cover-sheet-error" role="alert">{error}</p>}
        <Button variant="primary" size="lg" fullWidth onClick={photo ? save : pick} disabled={pending || opening}>
          {pending ? 'Saving…' : opening ? 'Opening…' : photo ? 'Save' : 'Choose a photo'}
        </Button>
      </div>
    </Modal>
  );
}
