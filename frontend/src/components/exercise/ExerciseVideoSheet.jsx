import Modal from '../shared/Modal';
import SectionLabel from '../shared/SectionLabel';
import ExerciseVideoCard from './ExerciseVideoCard';
import PlateBar from './PlateBar';

// The how-to video on its own, opened by the play button at the end of the Log screen's strip
// (ExerciseAboutStrip). The strip's Vitruvian Man opens the muscles (ExerciseAboutSheet); each icon
// opens only what it shows (decided 2026-11-08). Same sheet shape as the muscles' one, titled with
// the exercise's name.
//
// Nothing here fetches until "Play the video" is tapped (ExerciseVideoCard), and closing the sheet
// unmounts the player, which is what stops the video. The card's offline sentence is its one
// connectivity branch (resilience.md's register).
//
// With no video, the strip shows play struck through and this sheet says so instead of the
// player: videos come with Huddle's library exercises, so one of your own never has one, and a
// library exercise may not have one YET. Not a connectivity branch: `video` comes from the cached
// catalog, so the same exercise says the same thing in every mode.
//
// `load` ({ title, text, plates, unit }, utils/plates.js#platesForWeight) is what goes on the bar for the weight on
// the Log screen, under the video. The video is then one line until it plays, so both fit a phone. Worked
// out on the device: with no signal only the video is missing. `showsPlates` is
// whether the exercise has them at all, so one with no video says what is coming while the weight is under the bar's.
export default function ExerciseVideoSheet({ exerciseName, video, ownExercise = false, showsPlates = false, load = null, onClose }) {
  return (
    <Modal align="bottom" width={560} title={exerciseName} onClose={onClose} initialFocus="dialog">
      {video ? (
        <ExerciseVideoCard video={video} exerciseName={exerciseName} compact={!!load} />
      ) : (
        !load && <p className="exercise-video-none">{noVideoText(showsPlates, ownExercise)}</p>
      )}
      {load && (
        <section className="load-bar" aria-label={load.title}>
          <SectionLabel as="h3">{load.title}</SectionLabel>
          <div className="load-bar-card">
            <p className="load-bar-text">{load.text}</p>
            <PlateBar plates={load.plates} unit={load.unit} />
          </div>
        </section>
      )}
    </Modal>
  );
}

function noVideoText(showsPlates, ownExercise) {
  if (showsPlates) return 'Set a heavier weight to see its plates for each side.';
  return ownExercise
    ? 'How-to videos come with exercises from Huddle’s library. This one is your own, so it doesn’t have one.'
    : 'There’s no how-to video for this exercise yet.';
}
