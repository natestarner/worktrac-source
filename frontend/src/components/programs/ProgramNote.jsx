import { useState } from 'react';

// A program's note, as its page and a shared one show it. In a long one what follows its first empty line waits behind
// More, a line to a tip and what the tip is about in bold ("Too light: do more reps"). Whoever writes a note decides
// what always shows, and Huddle's own keep who it is for and what to do if something hurts there (Nate, 2026-12-29).
// A short note, or one with no empty line, is all there.
const LONG = 240;
const SUBJECT = /^([^:.?!]{2,30}): (.+)$/;

export default function ProgramNote({ note }) {
  const [open, setOpen] = useState(false);
  const [top, ...rest] = note.trim().split(/\n\s*\n/);
  if (rest.length === 0 || note.length <= LONG) return <p className="program-note">{note}</p>;
  return (
    <div className="program-note">
      {linesOf(top).map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {open && (
        <ul className="program-tips">
          {rest.flatMap(linesOf).map((line, i) => (
            <li key={i}>
              <Tip line={line} />
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="program-note-more"
        aria-expanded={open}
        aria-label={`${open ? 'Less' : 'More'}: about this program`}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Less' : 'More'}
      </button>
    </div>
  );
}

const linesOf = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

function Tip({ line }) {
  const [, subject, tip] = SUBJECT.exec(line) ?? [];
  return subject ? <><strong>{subject}:</strong> {tip}</> : line;
}
