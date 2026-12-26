import { useLayoutEffect, useRef, useState } from 'react';
import { IconNote } from '../shared/icons';

// The note left on the last workout, along the bottom of the summary card: two lines, then More. An exercise's page on
// Trends reads the note of the workout picked with it too; `about` is what its button says the note is.
//
// `hidden` is the card turned to another page. The note is about the last workout only, so it goes, but it
// keeps its space: turning the card must never move the steppers under it.
export default function LastWorkoutNote({ note, hidden, about = 'note from last time' }) {
  const text = useRef(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const el = text.current;
    if (!el || open) return undefined;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [note, open]);

  return (
    <div className={`summary-note${open ? ' is-open' : ''}`} style={hidden ? { visibility: 'hidden' } : undefined}>
      <IconNote size={13} />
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
