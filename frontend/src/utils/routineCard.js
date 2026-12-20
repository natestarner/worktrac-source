// The words and order of a routine card (the routines list hand-off, phase 1; Duet's loop 1, Dec 20,
// 2026). Pure, so the Routines list, the Log page's "Start a routine" and the routine page all say
// the same thing about a routine.
import { COOLDOWN, MAIN, WARMUP, formatRoutineLength, isTimedRoutine, roundsLabel, roundsOf, sectionOf } from './timedSteps';
import { localeFormat } from './datetime';

// Exercises in a routine, each counted once however often it plays ("An exercise used twice counts
// once").
export function exerciseCount(routine) {
  return new Set((routine?.exercises ?? []).map((s) => s.exerciseId)).size;
}

function exercisesText(n) {
  return n === 1 ? '1 exercise' : `${n} exercises`;
}

// The line under the name. Timed: "About 24 min · 6 exercises · 3 rounds", where the length says its
// untimed steps ("About 24 min + 1 untimed", timedSteps.js#formatRoutineLength) and a routine with no
// countdown at all says "All until done". Standard: "6 exercises", and never rounds: rounds on a
// standard routine are not played (Nate, Dec 13, RoutineBuilder.jsx), so a card must not promise them.
export function routineMeta(routine) {
  const count = exercisesText(exerciseCount(routine));
  if (!isTimedRoutine(routine)) return keepNumbersWithWords(count);
  const length = formatRoutineLength(routine.exercises, routine) ?? 'All until done';
  return keepNumbersWithWords([length, count, roundsLabel(routine)].filter(Boolean).join(' · '));
}

// A line may wrap, but never inside "6 exercises", "3 rounds" or "About 20 min": a number (or
// "About") is held to the word after it with a no-break space, as main's list did (Duet, round 1:
// "6 / exercises" at 320px and on the page).
export function keepNumbersWithWords(text) {
  return text.replace(/(About|\d+) /g, '$1\u00a0').replace(/rests until ready/g, 'rests\u00a0until\u00a0ready');
}

// Who the routine comes from, or null. "Managed by Nate" only on a family routine someone ELSE
// manages (`managedByYou`; a cache from before the field reads as not yours, which shows the name it
// always showed). "From Riley" on a routine a trainer assigned. A name the server could not resolve (a
// removed login) names nobody: never "null".
export function routineWho(routine) {
  if (routine?.family) {
    if (routine.managedByYou === true || !routine.managedByName) return null;
    return `Managed by ${routine.managedByName}`;
  }
  if (routine?.assignedByName) return `From ${routine.assignedByName}`;
  // A routine added from someone's link or Explore (Duet loop 2): "From Nate S. · your copy".
  return routine?.sourceName ? `From ${routine.sourceName} · your copy` : null;
}

function localDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

const DAY_MS = 24 * 60 * 60 * 1000;

// When it was last done, in a few words: "Mon" within the week, "Dec 3" this year, "Dec 3, 2025"
// before it. Today is said by the caller ("Done today").
function lastDoneWhen(lastDoneAt, now) {
  const then = new Date(lastDoneAt);
  const days = Math.round((localDay(now) - localDay(then)) / DAY_MS);
  if (days >= 1 && days <= 6) return localeFormat(then, { weekday: 'short' });
  if (then.getFullYear() === now.getFullYear() && days > 0) return localeFormat(then, { month: 'short', day: 'numeric' });
  return localeFormat(then, { month: 'short', day: 'numeric', year: 'numeric' });
}

// The card's last line: { text, today }. "Not done yet"; "Done today" (shown green); "Done 12 times ·
// last Mon"; "Done once · last Dec 3, 2025" once it is over a year back. A count with no date (an
// older server) is just the count.
export function lastDoneLine(routine, now = new Date()) {
  const times = Number(routine?.timesDone) || 0;
  if (times <= 0 || !routine?.lastDoneAt) {
    return { text: times > 0 ? timesText(times) : 'Not done yet', today: false };
  }
  if (localDay(new Date(routine.lastDoneAt)) === localDay(now)) return { text: 'Done today', today: true };
  // "last Thu" / "last Dec 3, 2025" never splits at 320px, like the numbers (Duet, round 2).
  const last = `last ${lastDoneWhen(routine.lastDoneAt, now)}`.replace(/ /g, '\u00a0');
  return { text: `${keepNumbersWithWords(timesText(times))} · ${last}`, today: false };
}

function timesText(n) {
  return n === 1 ? 'Done once' : `Done ${n} times`;
}

// The drawings row: every exercise in play order, once each, in up to three groups (warm-up, workout,
// cool-down) so the card can leave a gap between them. The workout group carries `repeats` (its
// rounds) when it plays more than once on a timed routine, for the orange "×3" line. A standard
// routine is one group: its sections and rounds are not played.
export function drawingGroups(routine) {
  const steps = routine?.exercises ?? [];
  const timed = isTimedRoutine(routine);
  const seen = new Set();
  const groups = [];
  for (const section of timed ? [WARMUP, MAIN, COOLDOWN] : [MAIN]) {
    const items = [];
    for (const step of steps) {
      if (timed && sectionOf(step) !== section) continue;
      if (seen.has(step.exerciseId)) continue;
      seen.add(step.exerciseId);
      items.push({ exerciseId: step.exerciseId, name: step.exerciseName });
    }
    if (items.length === 0) continue;
    const rounds = timed && section === MAIN ? roundsOf(routine) : 1;
    groups.push({ section, items, repeats: rounds > 1 ? rounds : null });
  }
  return groups;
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
  { id: 'own', label: 'Your order' },
  { id: 'recent', label: 'Recently done' },
  { id: 'name', label: 'Name A to Z' },
];

export function routineSortLabel(id) {
  return (ROUTINE_SORTS.find((s) => s.id === id) ?? ROUTINE_SORTS[0]).label;
}

const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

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

// The filter chips, each shown only when it matches something (Duet, loop 1), with its count.
// "Family" uses the household's own word (a Pro practice says "Group"), passed in.
export function routineChips(routines, familyWord = 'Family') {
  const list = routines ?? [];
  const chips = [
    { id: 'family', label: familyWord, test: (r) => r.family === true },
    { id: 'timed', label: 'Timed', test: (r) => isTimedRoutine(r) },
    { id: 'trainer', label: 'From a trainer', test: (r) => !r.family && !!r.assignedByName },
  ];
  return chips.map((c) => ({ ...c, count: list.filter(c.test).length })).filter((c) => c.count > 0);
}

// The search and the chips together. Search is by name, ignoring case and accents.
export function filterRoutines(routines, { query = '', chip = null, chips = [] } = {}) {
  const q = query.trim().toLocaleLowerCase();
  const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  const needle = fold(q);
  const test = chips.find((c) => c.id === chip)?.test;
  return (routines ?? []).filter((r) => (!needle || fold(r.name ?? '').includes(needle)) && (!test || test(r)));
}
