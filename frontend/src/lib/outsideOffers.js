// The one step up a timed routine's review has offered somebody because of what they lift outside it
// (utils/nextWeights.js#liftedElsewhere), so it is offered once and then left alone: somebody who lifts heavy and
// also does a circuit has the same reason in every workout, and would be asked in every one.
//
// { [`${personId}:${stepId}:${exerciseId}`]: { weight, run } }. `run` is the one it showed in, where it stays for
// as long as that review is open, a reload included. Another weight in the routine makes another offer.
//
// Kept on the device, like lib/warmupHint.js: a new one offers it once more, which costs nothing. Storage that
// can't be read or written means the same, never a throw.
const KEY = 'huddle-outside-offers';

const nameOf = ({ personId, line }) => `${personId}:${line.stepId}:${line.exerciseId}`;
const weightOf = ({ weight, unit }) => `${weight} ${unit}`;

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

/** Whether this offer was already made in an earlier run of the routine. */
export function madeBefore(place, offer) {
  const made = read()[nameOf(place)];
  return made?.weight === weightOf(offer) && made.run !== place.runKey;
}

/** `made`: [{ personId, runKey, line, offer }], the ones on screen. */
export function noteMade(made) {
  if (made.length === 0) return;
  const held = read();
  for (const { offer, ...place } of made) held[nameOf(place)] = { weight: weightOf(offer), run: place.runKey };
  try {
    localStorage.setItem(KEY, JSON.stringify(held));
  } catch {
    // Offered again next time, which is all that is lost.
  }
}
