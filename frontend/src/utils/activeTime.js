// Active time: the time recorded on sets (holds, carries, runs, rides, stretches), added up. Never how
// long a workout was open, and never rest. Trends shows it as a weekly bar and in the consistency
// grid's day label, and both say it through this one function so they cannot word it differently.
//
// Seconds under a minute (a single 45-second plank is real work and "1 min" would overstate it), then
// whole minutes, then "1 hr 12 min" -- the same hour wording as the end-of-workout card's duration.
export function formatActiveTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total < 60) return `${total} sec`;
  const minutes = Math.round(total / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (rest === 0) return `${hours} hr`;
  return `${hours} hr ${rest} min`;
}
