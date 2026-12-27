import { useEffect, useRef, useState } from 'react';
import { updateExercisePicture } from '../../api/exercises';
import { useExercises } from '../../hooks/useExercises';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useUI } from '../../context/UIContext';
import Modal from '../shared/Modal';
import OfflineNotice from '../shared/OfflineNotice';
import { ExerciseAboutContent } from './ExerciseAboutSheet';
import ExercisePicturePicker from './ExercisePicturePicker';
import { usePicturePicking } from './usePicturePicking';

const DIDNT_SAVE = "Your picture didn't save. Try again.";

// "About this exercise" on the Log screen, for whoever may change this exercise's picture (one of the
// household's own: ExerciseDetail decides who). The picture is a button, with a pencil on its corner, and
// this is the ONE place an existing exercise's picture is changed (Nate, 2026-12-27; it was a row in
// Customize). Everyone else, and every library exercise, gets ExerciseAboutSheet: the same sheet with a
// plain picture, so nothing looks tappable that isn't.
//
// The picker takes the sheet over, like Add exercise's (usePicturePicking), and X and Escape go back to
// the muscles. A gated write, saved on choosing: the picture moves at once and goes back if the save
// fails. The reason is said IN the sheet, because the toast is behind it, unless the sheet has closed.
export default function OwnExerciseAboutSheet({ exercise, picture, synced = true, onPictureSaved, onClose, ...content }) {
  const { exercises: catalog } = useExercises();
  const { showToast } = useUI();
  const { picking, rowRef, openPicker, closePicker } = usePicturePicking();
  const [imageKey, setImageKey] = useState(picture.imageKey);
  const [problem, setProblem] = useState(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const { online, pending, run } = useGatedMutation({
    offlineMessage: 'Changing the picture needs a connection.',
    errorMessage: DIDNT_SAVE,
    showServerMessage: true,
    onError: (message) => (open.current ? setProblem(message) : showToast(message, { tone: 'error' })),
  });

  const savePicture = run(async (next) => {
    const previous = imageKey;
    setProblem(null);
    setImageKey(next);
    try {
      await onPictureSaved(await updateExercisePicture(exercise.id, next));
    } catch (error) {
      setImageKey(previous);
      throw error;
    }
  });

  return (
    <Modal
      align="bottom"
      width={560}
      title={picking ? 'Choose a picture' : exercise.name}
      onClose={picking ? closePicker : onClose}
      initialFocus="dialog"
    >
      {picking && (
        <ExercisePicturePicker
          exerciseName={exercise.name}
          catalog={catalog}
          value={imageKey}
          onPick={(key) => {
            closePicker();
            if (key !== imageKey) savePicture(key);
          }}
        />
      )}
      <div hidden={picking}>
        <OfflineNotice message="Changing the picture needs a connection." />
        {problem && (
          <div role="alert" className="field-error exercise-about-problem">
            {problem}
          </div>
        )}
        <ExerciseAboutContent
          {...content}
          exerciseName={exercise.name}
          picture={{ ...picture, imageKey }}
          changePicture={{ ref: rowRef, disabled: !online || !synced || pending, onOpen: openPicker }}
        />
      </div>
    </Modal>
  );
}
