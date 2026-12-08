// What the player and the playing bar SAY about a moment of the run (phase 4): one wording for both,
// so the bar never names a step differently from the screen it opens.

import { formatRestTime } from '../../utils/datetime';
import { formatTarget } from '../../utils/formatSet';
import { SEGMENT } from '../../utils/timedPlay';

// What is on now: "Get ready", "Rest", or the step's exercise.
export function nowTitle(view) {
  if (!view) return '';
  if (view.kind === SEGMENT.READY) return 'Get ready';
  if (view.kind === SEGMENT.REST) return 'Rest';
  return view.step?.exerciseName ?? 'Step';
}

// The big clock: what is left of a timed segment (rounded up, so it reads 0:01 until it is over), or,
// on a step that waits for Done, how long it has taken so far.
export function clockText(view) {
  if (!view) return '0:00';
  if (view.waits) return formatRestTime(Math.floor(view.elapsedMs / 1000));
  return formatRestTime(Math.ceil((view.remainingMs ?? 0) / 1000));
}

// Under the clock: "of 5:00", or "Until done" for a step that waits.
export function clockCaption(view) {
  if (!view) return '';
  if (view.waits) return 'Until done';
  return `of ${formatRestTime(Math.round(view.totalMs / 1000))}`;
}

// "12:30 left", "12:30 left + 2 untimed", "2 untimed left".
export function routineLeftText(view) {
  if (!view) return '';
  const seconds = Math.ceil(view.routineLeftMs / 1000);
  const untimed = view.untimedLeft > 0 ? `${view.untimedLeft} untimed` : null;
  if (seconds <= 0) return untimed ? `${untimed} left` : 'Last step';
  return untimed ? `${formatRestTime(seconds)} left + ${untimed}` : `${formatRestTime(seconds)} left`;
}

// "Step 2 of 5" (the get-ready counts as the first step's).
export function stepCountText(view) {
  if (!view) return '';
  return `Step ${view.stepIndex + 1} of ${view.stepCount}`;
}

// One person's own target for a step ("135 lb × 10"), or null.
export function targetText(target) {
  if (!target) return null;
  return formatTarget({ targetWeight: target.weight, targetReps: target.reps, targetUnit: target.unit });
}

// The short line the playing bar shows under the step: "0:42 left", "1:05 so far", "Paused".
export function barDetail(view) {
  if (!view) return '';
  if (view.paused) return `Paused · ${clockText(view)}`;
  return view.waits ? `${clockText(view)} so far` : `${clockText(view)} left`;
}
