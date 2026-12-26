import { IconCheck } from './icons';

// How far along an exercise is, in its picture's corner: "×3", then "1/3", then the check (Nate,
// 2026-12-25). Sets of a target on a self-paced routine's card, rounds in the timed player's list. Its
// parent is position: relative and says the same in words.
export default function ProgressBadge({ count = 0, of = null, done, isNew = false }) {
  if (done) {
    return (
      <span className={`routine-run-check${isNew ? ' routine-run-check--new' : ''}`} aria-hidden="true">
        <IconCheck size={12} />
      </span>
    );
  }
  if (of == null) return null;
  return (
    <span className={`routine-run-sets${count > 0 ? ' routine-run-sets--on' : ''}`} aria-hidden="true">
      {count > 0 ? `${count}/${of}` : `×${of}`}
    </span>
  );
}
