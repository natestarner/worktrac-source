// A logged set's number, in a circle, and the way to say it was a warm-up: tap it and it becomes a W, tap again and
// it is a set once more (Nate, 2026-12-26). The tap area is the row's height, well past the circle.
//
// Without `onToggle` (someone who may only look) it is just the circle. A set still saving takes the tap like any other.
export default function SetNumber({ number, warmup, onToggle, describedBy }) {
  const circle = (
    <span className={`set-number-circle${warmup ? ' set-number-circle--warmup' : ''}`} aria-hidden="true">
      {warmup ? 'W' : number}
    </span>
  );
  if (!onToggle) return circle;
  return (
    <button type="button" className="set-number-button" aria-label="Warm-up" aria-pressed={warmup} aria-describedby={describedBy} onClick={onToggle}>
      {circle}
    </button>
  );
}
