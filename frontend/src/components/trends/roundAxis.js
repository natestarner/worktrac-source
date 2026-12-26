// The weekly chart's value axis (Duet loop 5, N25): round ticks with the top rounded up, 0, 10, 20,
// 30, 40 rather than fractions of the tallest bar.
//
// At most FOUR steps (five labels), each 1, 2, 2.5 or 5 times a power of ten, and a whole number:
// - 2.5 only from 25 up, so a count of workouts never reads 0, 2.5, 5, 7.5, 10 (round 1);
// - four steps, not five, because the plot is ~100px tall and six labels there crowd each other (round 2).
// An empty range keeps a 0-4 axis so the chart still has a scale.
export const MAX_AXIS_STEPS = 4;

export function roundAxis(max) {
  if (!(max > 0)) return { top: 4, ticks: [0, 1, 2, 3, 4] };
  const rough = max / MAX_AXIS_STEPS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const multipliers = power >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  const step = Math.max(1, multipliers.map((m) => m * power).find((s) => s >= rough));
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let t = 0; t <= top + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  return { top, ticks };
}
