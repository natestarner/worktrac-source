import { useId } from 'react';
import ExerciseThumb from '../shared/ExerciseThumb';
import { exerciseIcon } from '../../utils/exerciseIcons';

// The "Picture" row in Add exercise and Customize: what the exercise will look like, and the way to
// the picker (ExercisePicturePicker). Its accessible NAME is just "Picture"; what is set is its
// description, like the "Muscles worked" row.
//
// aria-disabled rather than disabled: choosing a picture in Customize saves at once and hands focus
// back here while that save runs, and a natively disabled button would drop the focus out of the
// dialog, where Escape no longer reaches it.
export default function PictureField({ imageKey, exerciseName, catalog, suggested = false, disabled = false, onChoose, buttonRef, style }) {
  const idBase = useId();
  const label = pictureName(imageKey, catalog);
  return (
    <div className="muscles-field" style={style}>
      <button
        ref={buttonRef}
        type="button"
        className="muscles-field-toggle picture-field-toggle pressable"
        aria-labelledby={`${idBase}-title`}
        aria-describedby={`${idBase}-summary${suggested ? ` ${idBase}-source` : ''}`}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onChoose();
        }}
      >
        <ExerciseThumb key={imageKey ?? 'none'} exercise={{ name: exerciseName, imageKey }} />
        <span className="muscles-field-text">
          <span id={`${idBase}-title`} className="exercise-form-label">
            Picture
          </span>
          <span id={`${idBase}-summary`} className={`muscles-field-summary${imageKey ? '' : ' muscles-field-summary--empty'}`}>
            {label}
          </span>
          {suggested && (
            <span id={`${idBase}-source`} className="muscles-field-source">
              Suggested from the name
            </span>
          )}
        </span>
        <span className="muscles-field-action" aria-hidden="true">
          {imageKey ? 'Change' : 'Choose'}
        </span>
      </button>
    </div>
  );
}

// A picture's name: the library exercise it was drawn for, or the simple icon's. A key this build's
// catalog doesn't know (a newer server's) still counts as chosen.
function pictureName(imageKey, catalog) {
  if (!imageKey) return 'None chosen (optional)';
  return exerciseIcon(imageKey)?.name ?? catalog.find((row) => row.isGlobal && row.imageKey === imageKey)?.name ?? 'Chosen';
}
