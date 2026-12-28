import Modal from '../shared/Modal';
import Button from '../shared/Button';
import SectionLabel from '../shared/SectionLabel';
import BodyMap from './BodyMap';
import ExerciseVideoCard from './ExerciseVideoCard';
import { muscleName } from '../../utils/muscles';
import MuscleMapOffNote from './MuscleMapOffNote';
import ExerciseThumb from '../shared/ExerciseThumb';
import { IconChevronRight, IconPencil, IconPlay } from '../shared/icons';
import { MUSCLE_MAP_OFF } from '../../hooks/useMuscleMap';

// "About this exercise": what it works, drawn on a body, front and back. Opened from the strip
// under the exercise's name (ExerciseAboutStrip). A bottom sheet on a phone, capped in width on an
// iPad. On the Log screen it holds the muscles ONLY: the strip's play button opens the how-to video
// in its own sheet (ExerciseVideoSheet) -- one icon, one sheet (decided 2026-11-08). The previews
// (ExercisePreview.jsx) still show both, since they have a single "About" entry and no play button.
//
// Nothing in here touches the network: the muscles come with the exercise catalog (cached for
// offline use like the names), and the body art is a build asset. So it opens and draws the same
// in every connectivity mode -- parity-exercise-about.spec.ts holds it to that.
//
// The body figure is a per-person display preference (PERSON_DEFAULTS.bodyFigure). Until the
// person picks one it draws the male body straight away -- no question first (Nate, 2026-11-08) --
// with the two-button switch under the diagram. Only a tap on the switch stores a choice, and that
// choice then holds for every exercise this person opens on this device.
//
// The diagram, the question and the switch all sit behind the account-wide muscle highlighter
// setting (`muscleMap`, hooks/useMuscleMap.js), off by default. Off, MuscleMapOffNote takes their
// place and the muscle lists stay: they are text, and the setting is about the drawings.
//
// ⚠️ The switch's accessible names are "Show a male body" / "Show a female body", not the visible
// "Male" / "Female": "Male" is a substring of "Female", and Playwright matches names by substring.
// The .seg markup is SegmentedToggle's, written out because that primitive has no
// per-option aria-label.

const FIGURES = [
  { value: 'male', label: 'Male', name: 'Show a male body' },
  { value: 'female', label: 'Female', name: 'Show a female body' },
];

function FigureSwitch({ value, onChange }) {
  return (
    <div role="group" aria-label="Body diagram" className="seg">
      {FIGURES.map((f) => (
        <button
          key={f.value}
          type="button"
          onClick={() => onChange(f.value)}
          aria-label={f.name}
          aria-pressed={value === f.value}
          className={['seg-item', value === f.value && 'is-active', 'pressable'].filter(Boolean).join(' ')}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

function MuscleList({ title, codes, tone }) {
  const names = codes.map(muscleName).filter(Boolean);
  if (names.length === 0) return null;
  return (
    <div className="exercise-about-list">
      <SectionLabel as="h3">{title}</SectionLabel>
      <ul>
        {names.map((name) => (
          <li key={name}>
            <span className={`exercise-about-swatch exercise-about-swatch--${tone}`} aria-hidden="true" />
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The picture, with a pencil on its corner to say it can be changed (Nate, 2026-12-27, over a word under it).
// aria-disabled rather than disabled: choosing a
// picture hands focus back here while it saves, and a natively disabled button would drop the focus out
// of the sheet, where Escape no longer reaches it.
function PictureButton({ picture, ref, disabled, onOpen }) {
  return (
    <button
      ref={ref}
      type="button"
      className="exercise-about-picture pressable"
      aria-label={picture?.imageKey ? 'Change picture' : 'Add picture'}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onOpen();
      }}
    >
      <ExerciseThumb key={picture?.imageKey ?? 'none'} exercise={picture} />
      <span className="exercise-about-picture-cue">
        <IconPencil size={14} />
      </span>
    </button>
  );
}

// The how-to video of one of the household's own exercises, for whoever may change it (OwnExerciseAboutSheet): whose
// it is, or the offer to add one. Watching it is the How-to button's, on the Log screen. aria-disabled for the
// picture button's reason.
function VideoRow({ video, unavailable, ref, disabled, onOpen }) {
  const has = video || unavailable;
  const which = video ? `${video.sourceLabel} on YouTube` : unavailable ? 'This video can’t be played any more' : 'A YouTube link';
  return (
    <button
      ref={ref}
      type="button"
      className="exercise-about-video pressable"
      aria-label={has ? `Change the how-to video. ${which}` : 'Add a how-to video'}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onOpen();
      }}
    >
      <IconPlay size={20} />
      <span className="exercise-about-video-text">
        <span>{has ? 'How-to video' : 'Add a how-to video'}</span>
        <span className="exercise-about-video-which">{which}</span>
      </span>
      <span className="exercise-about-video-action" aria-hidden="true">
        {has ? 'Change' : <IconChevronRight size={16} />}
      </span>
    </button>
  );
}

// `video` (utils/exerciseVideo.js) adds the how-to video below the muscles. The previews pass it;
// the Log screen does not, because its play button opens the video in a sheet of its own.
//
// ⚠️ Nothing in here may scrollIntoView. The combined sheet used to scroll to the video when it was
// opened from play, and on iOS Safari that also scrolls the page behind the fixed overlay: the
// sheet's header, Close button included, ended up above the screen with no way to scroll back.
//
// The sheet's contents, without the sheet, for a caller that draws them inside a dialog of its own:
// a sheet over a dialog is two scrims and two focus traps.
// `settingsLink={false}` names Settings without linking to it (MuscleMapOffNote says when).
// `picture` is the exercise's catalog row (its `imageKey`), drawn at the top beside the muscle names
// so the sheet answers "which exercise is this?" before "what does it work?". With the muscle
// highlighter off (the default) the sheet was two lists of words. No row, or a row with no
// picture, draws ExerciseThumb's dumbbell, so the head is the same shape for every exercise.
// `changePicture` ({ ref, disabled, onOpen }) makes that picture a button, and `changeVideo` adds the row the
// how-to video is added and changed from (OwnExerciseAboutSheet).
export function ExerciseAboutContent({ exerciseName, picture = null, muscles, bodyFigure, onChooseFigure, muscleMap = MUSCLE_MAP_OFF, settingsLink = true, onAddMuscles = null, changePicture = null, changeVideo = null, video = null, children }) {
  const hasMuscles = muscles.primary.length > 0;
  // Male until chosen, the same fallback as the Trends muscle map (TrendsTab).
  const figure = bodyFigure ?? 'male';
  return (
    <>
      <div className="exercise-about-head">
        {changePicture ? <PictureButton picture={picture} {...changePicture} /> : <ExerciseThumb exercise={picture} />}
        {!hasMuscles ? (
          <div className="exercise-about-empty">
            <p>No muscles are listed for this exercise yet.</p>
            {onAddMuscles && (
              <Button variant="secondary" onClick={onAddMuscles}>
                Add muscles worked
              </Button>
            )}
          </div>
        ) : (
          <div className="exercise-about-lists">
            <MuscleList title="Primary muscles" codes={muscles.primary} tone="primary" />
            <MuscleList title="Secondary muscles" codes={muscles.secondary} tone="secondary" />
          </div>
        )}
      </div>
      {changeVideo && <VideoRow {...changeVideo} />}
      {hasMuscles && (
        <div className="exercise-about-map">
          {!muscleMap.on ? (
            <MuscleMapOffNote muscleMap={muscleMap} link={settingsLink} />
          ) : (
            <>
              <div className="exercise-about-bodies">
                <BodyMap primary={muscles.primary} secondary={muscles.secondary} gender={figure} view="front" label="Front of the body" />
                <BodyMap primary={muscles.primary} secondary={muscles.secondary} gender={figure} view="back" label="Back of the body" />
              </div>
              <div className="exercise-about-figure">
                <FigureSwitch value={figure} onChange={onChooseFigure} />
              </div>
            </>
          )}
        </div>
      )}
      <ExerciseVideoCard video={video} exerciseName={exerciseName} />
      {children}
    </>
  );
}

export default function ExerciseAboutSheet({ exerciseName, onClose, ...content }) {
  return (
    <Modal align="bottom" width={560} title={exerciseName} onClose={onClose} initialFocus="dialog">
      <ExerciseAboutContent exerciseName={exerciseName} {...content} />
    </Modal>
  );
}
