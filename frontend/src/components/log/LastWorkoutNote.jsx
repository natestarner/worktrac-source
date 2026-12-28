import { useState } from 'react';
import { useCutText } from '../../hooks/useCutText';
import { IconNote } from '../shared/icons';

// The note left on the last workout, along the bottom of the summary card: two lines, then More. An exercise's page on
// Trends reads the note of the workout picked with it too; `about` is what its button says the note is.
//
// `hidden` is the card turned to another page. The note is about the last workout only, so it goes, but it
// keeps its space: turning the card must never move the steppers under it.
//
// A self-paced routine's step note (`step`) is the same line, in the words' own color: something to do now.
export default function LastWorkoutNote({ note, hidden, about = 'note from last time', step = false }) {
  const [open, setOpen] = useState(false);
  const [text, cut] = useCutText(note, open);

  return (
    <div className={`summary-note${step ? ' summary-note--step' : ''}${open ? ' is-open' : ''}`} style={hidden ? { visibility: 'hidden' } : undefined}>
      {!step && <IconNote size={13} />}
      <span ref={text} className="summary-note-text">{note}</span>
      {(cut || open) && (
        <button
          type="button"
          className="summary-note-more"
          aria-expanded={open}
          aria-label={`${open ? 'Less' : 'More'}: ${about}`}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  );
}
