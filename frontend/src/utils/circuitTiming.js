import { formatRestTime } from './datetime';
import { COUNTDOWN, countsSets, restText, roundRestOf } from './timedSteps';

// The times of a whole box in words: what most of its exercises have, and who differs (Nate, Dec 27: "it
// should be obvious that there are individual data points set"). The foot of each box in the builder
// ("0:40, 1 different · rest 0:20 · 1:00 between rounds"), its "Timing" sheet, and what a new
// exercise starts with all read the same answer. Pure.
//
// A time is its seconds, or null for Until done; a rest its seconds, 0 for none. The last exercise's own rest
// is never played (timedSteps.js#restAfter), so it is never counted.

const timeOf = (step) => (step.stepMode === COUNTDOWN && step.durationSeconds > 0 ? step.durationSeconds : null);
const restSecondsOf = (step) => (step.restAfterSeconds > 0 ? step.restAfterSeconds : 0);

// What MORE THAN HALF of the steps have is the box's usual value, and the rest of them are exceptions to it.
// With no such value there is no usual one, and nobody is an exception.
function usualOf(steps, valueOf) {
  const counts = new Map();
  for (const step of steps) counts.set(valueOf(step), (counts.get(valueOf(step)) ?? 0) + 1);
  const values = [...counts.keys()];
  const usual = values.find((value) => counts.get(value) * 2 > steps.length);
  return { values, has: usual !== undefined, usual, others: usual === undefined ? [] : steps.filter((s) => valueOf(s) !== usual) };
}

// "0:40 and 0:30" for two values, in the order they come; "0:20 to 0:50" for more. Until done and none are
// said when they are among them.
function rangeText(values) {
  const times = values.filter((v) => v > 0);
  const [least, most] = [Math.min(...times), Math.max(...times)].map(formatRestTime);
  if (values.includes(null)) return times.length > 1 ? `${least} to ${most} or until done` : `${least} and until done`;
  if (values.includes(0)) return times.length > 1 ? `Up to ${most}` : `${least} or none`;
  return times.length === 2 ? times.map(formatRestTime).join(' and ') : `${least} to ${most}`;
}

const valueText = (kind, value) => (value > 0 ? formatRestTime(value) : kind === 'time' ? 'until done' : 'none');
const capital = (text) => text.replace(/^./, (c) => c.toUpperCase());

/**
 * One kind of timing ('time' or 'rest') across a box's steps:
 *   { value, seconds, mixed, hasUsual, untilDone, others: [{ step, text }] }
 * `value` is it in words, `seconds` what a wheel starts at (the usual one, else the first there is, else the
 * time an Until done step had as a Countdown), and `others` who differs from the usual one and what they have.
 */
export function timingOf(steps, kind) {
  const valueOf = kind === 'time' ? timeOf : restSecondsOf;
  const asked = kind === 'time' ? steps : steps.slice(0, -1);
  const { values, has, usual, others } = usualOf(asked, valueOf);
  const hidden = kind === 'time' ? steps.find((step) => step.durationSeconds > 0)?.durationSeconds : undefined;
  const first = values.find((v) => v > 0) ?? hidden;
  return {
    value: values.length === 0 ? 'None' : has ? capital(valueText(kind, usual)) : rangeText(values),
    seconds: has ? (usual ?? first) : (first ?? 0),
    mixed: values.length > 1,
    hasUsual: has,
    untilDone: has && usual === null,
    others: others.map((step) => ({ step, text: valueText(kind, valueOf(step)) })),
  };
}

const different = (timing) => (timing.others.length > 0 ? `, ${timing.others.length} different` : '');

function restWords(rest) {
  if (rest.hasUsual && rest.value === 'None') {
    const n = rest.others.length;
    return n === 0 ? null : `rest after ${n} ${n === 1 ? 'exercise' : 'exercises'}`;
  }
  return rest.value === 'None' ? null : `rest ${rest.value.replace(/^Up/, 'up')}${different(rest)}`;
}

/**
 * The foot of a box (timedSteps.js#groupsOf), on one or two lines: a phrase is never broken in the middle.
 * "0:40 each · rest 0:20 · 1:00 between rounds"; one at a time, the sets' rest comes first, because it does.
 */
export function timingText({ circuit, rounds, steps }) {
  const list = steps.map(({ step }) => step);
  const several = list.length > 1;
  const time = timingOf(list, 'time');
  const rest = several ? restWords(timingOf(list, 'rest')) : null;
  const sets = countsSets(circuit, list.length);
  const times = `${time.value}${several && !time.mixed && !time.untilDone ? ' each' : ''}${different(time)}`;
  let between = null;
  if (circuit && rounds > 1) {
    const text = restText(roundRestOf(circuit));
    between = `${text ? text.replace(/^Until/, 'until') : 'no rest'} between ${sets ? 'sets' : 'rounds'}`;
  }
  // "rest 0:20" would read as the rest between the sets, so there it says where it is.
  const afterSets = rest?.startsWith('rest after') ? rest : rest && `${rest.replace(/^rest /, '')} between exercises`;
  return [times, sets ? null : rest, between, sets ? afterSets : null]
    .filter(Boolean)
    .map((phrase) => phrase.replace(/ /g, '\u00a0'))
    .join(' \u00b7 ');
}
