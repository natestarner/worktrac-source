import { IconChevronRight, IconVitruvian } from '../shared/icons';
import { aboutLabel, primaryLine } from './muscleText';

// Under the exercise's name on the Log screen (Duet loop 4; the icon strip before it, 2026-11-06):
// an About line -- the Vitruvian Man glyph, the main muscles' names, a chevron -- that opens the
// About sheet, then the exercise's labeled actions (How-to, Note, Customize) in one row.
//
// ⚠️ NOTHING IN IT WAITS ON DATA, so its height is settled at first paint. It renders synchronously from the
// exercise it is given; an exercise with no muscles (a custom one, a temp row created offline, a
// catalog cached before the fields existed) gets the same two rows, its About line reading "About
// this exercise". Anything that could change the strip's height after first paint would move the
// steppers under someone's thumb (log-screen.md).
//
// The person's tags come after the muscles as plain text, outside the button: the arrow belongs to the
// muscles, which is all the sheet is about (Nate, 2026-12-26). On a phone they share the muscles' line
// and wrap under it when there are many; with room they have a row of their own (index.css).
//
// The About button's accessible name starts "About this exercise" (aboutLabel), which no other
// control on the Log screen contains and which contains none of theirs.
//
// `end` sits at the end of the muscles' line: Swap, at a step of a routine. The tags then go under it.
export default function ExerciseAboutStrip({ muscles, tags = [], onOpen, actions, end = null }) {
  const line = primaryLine(muscles);
  return (
    <div className="exercise-strip">
      <div className={`exercise-strip-line${end ? ' exercise-strip-line--end' : ''}`}>
        <button type="button" className="exercise-strip-about pressable" onClick={onOpen} aria-label={aboutLabel(muscles)}>
          <span className="exercise-strip-icon">
            <IconVitruvian size={16} />
          </span>
          <span className="exercise-strip-muscles">{line || 'About this exercise'}</span>
          <IconChevronRight size={14} className="exercise-strip-chevron" />
        </button>
        {end}
        {tags.length > 0 && (
          <div className="exercise-strip-tags">
            {tags.map((tag) => (
              <span key={tag.id} className="tag-label">
                {tag.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="exercise-strip-actions">{actions}</div>
    </div>
  );
}
