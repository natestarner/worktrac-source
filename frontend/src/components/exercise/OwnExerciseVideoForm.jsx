import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isOfflineError } from '../../api/client';
import { lookUpVideo, updateExerciseVideo } from '../../api/exercises';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { accountVocab } from '../../utils/accountVocab';
import { exerciseVideo, shortLink } from '../../utils/exerciseVideo';
import Button from '../shared/Button';
import Input from '../shared/Input';
import OfflineNotice from '../shared/OfflineNotice';
import ExerciseVideoCard from './ExerciseVideoCard';

const NO_ANSWER = "Couldn't reach YouTube. Try again.";
const TYPING_PAUSE_MS = 700;

// The how-to video of one of the household's own exercises: paste a YouTube link, play it here, save it. Drawn
// inside the About sheet (OwnExerciseAboutSheet), which decides who gets it.
//
// The link is looked up as soon as it is pasted, or when typing pauses, by the server: whether YouTube lets it be
// played here, whose it is and its shape are never read from the link on the device (OwnExerciseVideos.java, which
// also writes what is said when it can't be used). Online-only, both the look-up and the save.
//
// `video`: the one it has now (utils/exerciseVideo.js), or null. `canRemove`: there is one to take off, which an
// unplayable one is too, though it can't be shown.
export default function OwnExerciseVideoForm({ exercise, video, canRemove, onSaved, onDone }) {
  const id = useId();
  const { account } = useAuth();
  const { showToast } = useUI();
  const saved = video ? shortLink(video) : '';
  const [typed, setTyped] = useState(saved);
  const [link, setLink] = useState(saved);
  const [problem, setProblem] = useState(null);
  const open = useRef(true);
  const startsEmpty = useRef(!canRemove);
  const root = useRef(null);
  const field = useRef(null);
  useEffect(() => {
    open.current = true;
    // The field for the first one, ready to paste into. With a video there already, the form itself: the keyboard
    // would come up over the player.
    (startsEmpty.current ? field : root).current?.focus({ preventScroll: true });
    return () => {
      open.current = false;
    };
  }, []);

  const wanted = typed.trim();
  useEffect(() => {
    if (wanted === link) return undefined;
    const pause = setTimeout(() => setLink(wanted), TYPING_PAUSE_MS);
    return () => clearTimeout(pause);
  }, [wanted, link]);

  const changed = link !== saved;
  const lookup = useQuery({
    queryKey: queryKeys.videoLookup(link),
    queryFn: () => lookUpVideo(link),
    enabled: changed && link !== '',
    // It was asked for by somebody watching: what went wrong is said at once, with Try again.
    retry: false,
    refetchOnWindowFocus: false,
    // Only for as long as the form is open: the video can be made private a minute later.
    gcTime: 0,
  });

  const { online, pending, run } = useGatedMutation({
    offlineMessage: 'Changing the video needs a connection.',
    errorMessage: "Your video didn't save. Try again.",
    showServerMessage: true,
    // The sheet covers a toast, so it is said here, unless the sheet has closed.
    onError: (message) => (open.current ? setProblem(message) : showToast(message, { tone: 'error' })),
  });
  const save = run(async (next) => {
    setProblem(null);
    await onSaved(await updateExerciseVideo(exercise.id, next));
    onDone();
  });

  const settled = wanted === link;
  const found = !changed ? video : exerciseVideo({ video: lookup.data });
  const shown = settled && link !== '' ? found : null;
  const checking = wanted !== '' && (settled ? changed && lookup.isFetching : true) && online;
  const refused = settled && changed && lookup.isError && !lookup.isFetching;
  const unreachable = refused && isOfflineError(lookup.error);
  const error = problem ?? (refused ? (unreachable ? NO_ANSWER : lookup.error.message) : undefined);

  return (
    <div ref={root} tabIndex={-1} className="video-form">
      <OfflineNotice message="Changing the video needs a connection." />
      <label className="video-form-label" htmlFor={id}>
        YouTube link
      </label>
      <Input
        ref={field}
        id={id}
        type="url"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="Paste a link"
        value={typed}
        error={error}
        onChange={(e) => {
          setProblem(null);
          setTyped(e.target.value);
        }}
        onPaste={(e) => {
          // Pasted over nothing, or over all of it, a link is whole: no pause to wait for.
          const { value, selectionStart, selectionEnd } = e.currentTarget;
          const pasted = e.clipboardData?.getData('text')?.trim();
          if (!pasted || selectionEnd - selectionStart !== value.length) return;
          e.preventDefault();
          setProblem(null);
          setTyped(pasted);
          setLink(pasted);
        }}
      />
      {unreachable && !problem && (
        <Button size="sm" onClick={() => lookup.refetch()} style={{ marginTop: 'var(--space-2)' }}>
          Try again
        </Button>
      )}
      {!error && !shown && (
        <p className="video-form-help" role="status">
          {checking ? 'Finding the video…' : 'Public and unlisted videos work. A link with a start time starts there.'}
        </p>
      )}
      {shown && (
        <>
          <ExerciseVideoCard key={shown.videoId + (shown.startSeconds ?? '')} video={shown} exerciseName={exercise.name} preview />
          <p className="video-form-help">{`Everyone in your ${accountVocab(account?.vocab).account} who has this exercise sees\u00a0it.`}</p>
        </>
      )}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        className="video-form-save"
        disabled={!online || pending || !changed || !shown}
        onClick={() => save(link)}
      >
        Save
      </Button>
      {canRemove && (
        <Button variant="danger" fullWidth className="video-form-remove" disabled={!online || pending} onClick={() => save(null)}>
          Remove the video
        </Button>
      )}
    </div>
  );
}
