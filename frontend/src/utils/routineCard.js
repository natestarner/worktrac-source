// The words and order of a routine card (the routines list hand-off, phase 1; Duet's loop 1, Dec 20,
// 2026). Pure, so the Routines list, the Log page's "Start a routine" and the routine page all say
// the same thing about a routine.
import { COOLDOWN, WARMUP, groupsOf, isTimedRoutine, joinLoose, roundsLabel, routineTotalLines } from './timedSteps';
import { localeFormat } from './datetime';
import { EQUIPMENT, exerciseEquipment } from './exerciseEquipment';
import { routineTags } from './workoutType';

// Exercises in a routine, each counted once however often it plays ("An exercise used twice counts
// once").
export function exerciseCount(routine) {
  return new Set((routine?.exercises ?? []).map((s) => s.exerciseId)).size;
}

// Read as self-paced where its type is missing (a cache from before there were two).
const unclocked = (routine) => ({ ...routine, timed: false });

export function exercisesText(n) {
  return n === 1 ? '1 exercise' : `${n} exercises`;
}

// The line under the name on the routine's page. Timed: "About 24 min · Timed · 6 exercises · 3 rounds", and a
// routine with no countdown at all says "All until done". The untimed steps and rests until ready are the
// second line (routineMetaExtra). Self-paced: "6 exercises · Self-paced · 1 superset", and never the routine's own rounds, which
// aren't played there (Nate, Dec 13): a card must not promise them.
export function routineMeta(routine) {
  const count = exercisesText(exerciseCount(routine));
  if (!isTimedRoutine(routine)) return keepNumbersWithWords([count, 'Self-paced', roundsLabel(unclocked(routine))].filter(Boolean).join(' · '));
  const length = routineTotalLines(routine.exercises, routine).main ?? 'All until done';
  return keepNumbersWithWords([length, 'Timed', count, roundsLabel(routine)].filter(Boolean).join(' · '));
}

// The routine page's smaller second line on a timed routine: "Plus 1 untimed step and rests until
// ready", the builder bar's own words (timedSteps.js#routineTotalLines). Null when there is nothing
// to add, and on a routine with no countdown at all (its first line already says "All until done").
export function routineMetaExtra(routine) {
  if (!isTimedRoutine(routine)) return null;
  const { main, sub } = routineTotalLines(routine.exercises, routine);
  if (!main || !sub) return null;
  return keepNumbersWithWords(sub.charAt(0).toUpperCase() + sub.slice(1));
}

// A line may wrap, but never inside "6 exercises", "3 rounds" or "About 20 min": a number (or
// "About") is held to the word after it with a no-break space, as main's list did (Duet, round 1:
// "6 / exercises" at 320px and on the page).
export function keepNumbersWithWords(text) {
  return text.replace(/(About|\d+) /g, '$1\u00a0').replace(/rests until ready/g, 'rests\u00a0until\u00a0ready');
}

// Who the routine comes from, or null. "Managed by Nate" only on a family routine someone ELSE
// manages (`managedByYou`; a cache from before the field reads as not yours, which shows the name it
// always showed). One added from a link or Explore still says so once it is a family one, "From Huddle ·
// Managed by Nate" (turning Family on lost it; Nate, 2026-12-27), without "your copy": it is everyone's.
// "From Riley" on a routine a trainer assigned. A name the server could not resolve (a removed login)
// names nobody: never "null".
export function routineWho(routine) {
  if (routine?.family) {
    const from = routine.sourceName ? `From ${routine.sourceName}` : null;
    const managed = routine.managedByYou === true || !routine.managedByName ? null : `Managed by ${routine.managedByName}`;
    return [from, managed].filter(Boolean).join(' · ') || null;
  }
  if (routine?.assignedByName) return `From ${routine.assignedByName}`;
  // A routine added from someone's link or Explore (Duet loop 2): "From Nate S. · your copy".
  return routine?.sourceName ? `From ${routine.sourceName} · your copy` : null;
}

function localDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

const DAY_MS = 24 * 60 * 60 * 1000;

// When it was last done, as it reads after a count: "yesterday", "last Mon", "last Dec 3".
export function lastWhen(lastDoneAt, now = new Date()) {
  const days = Math.round((localDay(now) - localDay(new Date(lastDoneAt))) / DAY_MS);
  return days === 1 ? 'yesterday' : `last ${lastDoneWhen(lastDoneAt, now)}`;
}

// The day alone, in a few words: "Mon" within the week, "Dec 3" this year, "Dec 3, 2025"
// before it. Today is said by the caller ("Done today").
function lastDoneWhen(lastDoneAt, now = new Date()) {
  const then = new Date(lastDoneAt);
  const days = Math.round((localDay(now) - localDay(then)) / DAY_MS);
  if (days >= 1 && days <= 6) return localeFormat(then, { weekday: 'short' });
  if (then.getFullYear() === now.getFullYear() && days > 0) return localeFormat(then, { month: 'short', day: 'numeric' });
  return localeFormat(then, { month: 'short', day: 'numeric', year: 'numeric' });
}

// The card's last line: { text, today }. "Not done yet"; "Done today" (shown green), or "Started today" when it was
// stopped early (`startedOnly`, routineTrends.js#onlyStartedToday); "Done 12 times ·
// last Mon"; "Done once · yesterday"; "Done once · last Dec 3, 2025" once it is over a year back. A count with no date (an
// older server) is just the count.
export function lastDoneLine(routine, now = new Date(), startedOnly = false) {
  const times = Number(routine?.timesDone) || 0;
  if (times <= 0 || !routine?.lastDoneAt) {
    return { text: times > 0 ? timesText(times) : 'Not done yet', today: false };
  }
  if (localDay(new Date(routine.lastDoneAt)) === localDay(now)) return startedOnly ? { text: 'Started today', today: false } : { text: 'Done today', today: true };
  // "last Thu" / "last Dec 3, 2025" never splits at 320px, like the numbers (Duet, round 2).
  const last = lastWhen(routine.lastDoneAt, now).replace(/ /g, '\u00a0');
  return { text: `${keepNumbersWithWords(timesText(times))} · ${last}`, today: false };
}

function timesText(n) {
  return n === 1 ? 'Done once' : `Done ${n} times`;
}

// The drawings row: every exercise in play order, once each, in the groups its page boxes them in (warm-up,
// workout, cool-down, and each circuit or superset) so the card can leave a gap between them. A group carries
// `repeats` (its rounds) when it goes around, for the orange "×3" line; one exercise's own sets don't, as in the
// lists (Nate, 2026-12-28). A self-paced routine's own rounds aren't played, so its Workout is a plain list.
export function drawingGroups(routine) {
  const seen = new Set();
  const timed = isTimedRoutine(routine);
  const groups = groupsOf(timed ? routine : unclocked(routine)).map((g) => ({ ...g, loose: g.loose || (!timed && !g.circuit && g.key !== WARMUP && g.key !== COOLDOWN) }));
  return joinLoose(groups, (list, { steps }) => ({ ...list, steps: [...list.steps, ...steps] }))
    .map(({ key, steps, rounds, loose }) => ({
      key,
      items: steps
        .filter(({ step }) => !seen.has(step.exerciseId) && seen.add(step.exerciseId))
        .map(({ step }) => ({ exerciseId: step.exerciseId, name: step.exerciseName })),
      repeats: !loose && rounds > 1 ? rounds : null,
    }))
    .filter(({ items }) => items.length > 0);
}

// What a screen reader hears for the drawings row, as one item: "6 exercises: Push-up, Squat, …".
export function drawingsLabel(routine) {
  const names = drawingGroups(routine).flatMap((g) => g.items.map((i) => i.name));
  return `${exercisesText(names.length)}: ${names.join(', ')}`;
}

// An exercise with no drawing (your own) is shown by the first letters of its first two words, so a
// row of them still reads as different exercises ("Sled Push" -> "SP", "Burpees" -> "B").
export function initialsOf(name) {
  const words = String(name ?? '')
    .trim()
    .split(/[\s\-_/]+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words
    .slice(0, 2)
    .map((w) => w.match(/[\p{L}\p{N}]/u)[0].toUpperCase())
    .join('');
}

// The sort menu. 'own' is the person's own order (the server's), the default.
export const ROUTINE_SORTS = [
  { value: 'own', label: 'Your order' },
  { value: 'recent', label: 'Recently done' },
  { value: 'name', label: 'Name A–Z' },
];

export function routineSortLabel(sort) {
  return (ROUTINE_SORTS.find((s) => s.value === sort) ?? ROUTINE_SORTS[0]).label;
}

export const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// `routines` arrives in the person's own order. Recently done puts never-done routines last, in their
// own order; Name A to Z ignores case and reads numbers as numbers ("Day 2" before "Day 10").
export function sortRoutines(routines, sort) {
  const list = [...(routines ?? [])];
  if (sort === 'name') return list.sort((a, b) => byName.compare(a.name ?? '', b.name ?? ''));
  if (sort === 'recent') {
    const at = (r) => (r.lastDoneAt ? new Date(r.lastDoneAt).getTime() : -Infinity);
    return list.sort((a, b) => at(b) - at(a));
  }
  return list;
}

// Text as a search compares it: no accents, no capitals.
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase();

// The search (Duet loop 5, N6: it replaced the Family / Timed / From a trainer chips). It matches the
// name and the words on a card's tags, ignoring case and accents: "timed", "self-paced", the
// household's word for a family routine ("Family", or "Group" on Pro, passed in) and "family" itself,
// a trainer's name on a routine they assigned, and its tags, Huddle's suggested type included where the caller
// has the exercises (`exerciseOf`). Then those with an exercise called that, after them (2.7's end user test, RTN-F9).
export function filterRoutines(routines, { query = '', familyWord = 'Family', exerciseOf = () => undefined } = {}) {
  const needle = fold(query.trim());
  if (!needle) return [...(routines ?? [])];
  const called = (r) => {
    const words = [r.name, isTimedRoutine(r) ? 'timed' : 'self-paced self paced', ...routineTags(r, exerciseOf)];
    if (r.family === true) words.push(familyWord, 'family');
    if (!r.family && r.assignedByName) words.push(r.assignedByName);
    return words.some((w) => fold(w).includes(needle));
  };
  const holds = (r) => (r.exercises ?? []).some((step) => fold(step.exerciseName ?? '').includes(needle));
  const found = (routines ?? []).filter(called);
  return [...found, ...(routines ?? []).filter((r) => !found.includes(r) && holds(r))];
}

// What a routine is done with, read from its exercises' names (utils/exerciseEquipment.js; there is no
// equipment field): "Dumbbell", "Barbell, Dumbbell", "No equipment" when every exercise is bodyweight,
// or null when it can't tell (Duet loop 5, N12). An exercise it can't place ("Other") says nothing.
export function routineEquipment(routine, exerciseById) {
  const ids = new Set(
    (routine?.exercises ?? []).map((s) => exerciseEquipment(exerciseById?.get(s.exerciseId) ?? { name: s.exerciseName })),
  );
  if (ids.size === 0) return null;
  const named = EQUIPMENT.filter((e) => ids.has(e.id) && e.id !== 'bodyweight' && e.id !== 'other');
  if (named.length > 0) return named.map((e) => e.name).join(', ');
  return ids.has('other') ? null : 'No equipment';
}

// The plain facts line on a brand cover (Explore's cards and a shared routine's page; N12): the
// first fact is the length (timed) or the size (self-paced), shown in amber, then the kind and what
// it needs. `full` adds the exercise count and rounds on a timed routine, for the page.
export function routineFacts(routine, exerciseById, { full = false } = {}) {
  const timed = isTimedRoutine(routine);
  const count = exercisesText(exerciseCount(routine));
  const lead = timed ? routineTotalLines(routine.exercises, routine).main ?? 'All until done' : count;
  const rest = [timed ? 'Timed' : 'Self-paced'];
  if (full && timed) rest.push(count, roundsLabel(routine));
  rest.push(routineEquipment(routine, exerciseById));
  return { lead: keepNumbersWithWords(lead), rest: rest.filter(Boolean).map(keepNumbersWithWords) };
}
