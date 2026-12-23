import { foldForSearch } from './foldText';

// Which library exercises a name somebody is typing is closest to: the picture and the muscles
// suggested for an exercise of their own. "Strict form barbell squat" -> Barbell Back Squat.
//
// Three kinds of word. The MOVEMENT decides whether two exercises are related at all; equipment and
// variations only choose between related ones, so "Cable Fly" is a fly before it is a cable exercise.
// Everything else in the name ("strict", "slow", "Dad's") matches nothing and costs nothing.
const EQUIPMENT = new Set([
  'barbell', 'dumbbell', 'cable', 'machine', 'smith', 'kettlebell', 'ez', 'bar', 'band', 'banded', 'landmine', 'sled',
]);
const VARIATION = new Set([
  'weighted', 'seated', 'standing', 'single', 'arm', 'leg', 'one', 'two', 'alternating', 'incline', 'decline',
  'close', 'wide', 'grip', 'assisted', 'paused', 'reverse',
]);
// Words a name is made of that say nothing on their own: "Turkish Get-up" is not a Push-up.
const FILLER = new Set(['the', 'a', 'an', 'with', 'on', 'and', 'to', 'of', 'in', 'my', 'up', 'down', 'over', 'out', 'hold']);
const SHORT_FOR = { db: 'dumbbell', bb: 'barbell', kb: 'kettlebell' };

function wordsOf(name) {
  const words = foldForSearch(name || '')
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1)
    .map((w) => SHORT_FOR[w] ?? singular(w));
  return new Set(words);
}

// "swings" -> "swing", "presses" -> "press". Both sides go through it, so an odd stem still matches.
function singular(word) {
  if (word.endsWith('sses')) return word.slice(0, -2);
  return word.length > 2 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

const isMovement = (word) => !EQUIPMENT.has(word) && !VARIATION.has(word) && !FILLER.has(word);

function score(typed, candidate) {
  let movement = 0;
  let total = 0;
  for (const word of candidate) {
    if (!typed.has(word)) total -= 1;
    else if (EQUIPMENT.has(word)) total += 2;
    else if (isMovement(word)) {
      movement += 1;
      total += 4;
    } else total += 1.5;
  }
  return movement === 0 ? null : total;
}

// Best first, at most `limit`; [] when nothing shares a movement word. Library rows only: another
// custom exercise's picture was itself somebody's guess. A row is also scored by its other names
// ("OHP"), and keeps its better score. Reads the cached catalog, so it answers the same offline.
export function closestExercises(name, catalog, { limit = 6 } = {}) {
  const typed = wordsOf(name);
  if (![...typed].some(isMovement)) return [];
  const scored = [];
  for (const row of catalog || []) {
    if (!row?.isGlobal) continue;
    const names = [row.name, ...(Array.isArray(row.aliases) ? row.aliases : [])];
    const best = names.map((n) => score(typed, wordsOf(n))).reduce((a, b) => (b !== null && (a === null || b > a) ? b : a), null);
    if (best !== null) scored.push({ row, best });
  }
  return scored
    .sort((a, b) => b.best - a.best || a.row.name.localeCompare(b.row.name))
    .slice(0, limit)
    .map(({ row }) => row);
}
