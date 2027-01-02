import { foldForSearch } from './foldText';
import { exerciseMuscles, muscleName } from './muscles';

export { foldForSearch };

// Forgiving, ranked matching for the exercise catalog. Splitting the query into tokens (rather
// than requiring one contiguous substring) is what lets "barbell squat" match "Barbell Back
// Squat" -- both tokens are present in the name, just not adjacent in that order.
//
// A catalog row is also found by its other names (`aliases`, library only: "OHP", "RDL") and by
// the muscles it mainly works ("chest"). Those rank BELOW every name match, so typing "bench" still
// lists the exercises called that first, and "chest" lists "Cable Chest Fly" before every other
// chest exercise. A catalog cached before either field existed simply has nothing to match there.
//
// What is typed is read the way people write exercises: "squats", "pull ups", "pullups" and "farmers
// carry" find Squat, Pull-up and Farmer's Carry, and "db row" finds Dumbbell Row (`readText`). The
// letters as typed always still match, so a half-typed word narrows the list as it did before.
//
// ⚠️ There are two more copies of the name and other-name rules: the server's (backend
// ExerciseSearch.java, so an AI app asking Huddle finds what typing here finds) and the Watch's
// (ExerciseSearch.swift). Change all three together: shared/exercise-search/cases.json checks each.

// Short forms and the two commonest misspellings, a whole word at a time. "bb" has to be read as a
// word before its letters are looked for, or it finds every dumBBell.
const SHORT_FORMS = new Map([
  ['db', 'dumbbell'],
  ['kb', 'kettlebell'],
  ['bb', 'barbell'],
  ['bw', 'bodyweight'],
  ['dumbell', 'dumbbell'],
  ['dumbel', 'dumbbell'],
  ['barbel', 'barbell'],
]);

const WORDS = /[\p{L}\p{N}]+/gu;

// Words that say HOW a movement is done, which hardly any exercise's name has: "alternating bicep
// curls" is Dumbbell Bicep Curl. And short forms too risky to read at once ("sa" is also half of
// "sandbag"). Read this way ONLY when what was typed finds nothing (`loosened`), so no search that
// already finds something changes.
const LOOSE_WORDS = new Map([
  ...['alternating', 'alternate', 'alt', 'left', 'right', 'slow', 'tempo', 'partial', 'partials', 'pulse',
    'pulses', 'pulsing', 'standing', 'weighted'].map((word) => [word, '']),
  ['flye', 'fly'],
  ['oh', 'overhead'],
  ['sa', 'single arm'],
  ['sl', 'single leg'],
]);

// "crunches" -> "crunch", "flyes" and "flies" -> "fly", "squats" -> "squat"; "press" stays. Only ever
// compared with another word put through the same steps, so a wrong guess ("abs" -> "ab") is harmless.
function singular(word) {
  if (word.length < 3 || !word.endsWith('s') || /(ss|us|is)$/.test(word)) return word;
  if (word.length > 4 && /(ies|yes)$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  return word.slice(0, -1);
}

// What a movement is done with. Typed in front of a name that says it without ("Dumbbell Hammer Curl" is Hammer
// Curl, "Cable Lat Pulldown" is Lat Pulldown), it is left out to find that one too (`namedWithout`).
const EQUIPMENT_WORDS = new Set(['dumbbell', 'barbell', 'kettlebell', 'cable', 'machine', 'band']);

// Text as the search compares it: `full` the folded letters with short forms written out, `words` its
// words, `singulars` the same words without their plurals.
function readText(text) {
  const full = foldForSearch(text)
    .replace(/['\u2019]/g, '')
    .replace(WORDS, (word) => SHORT_FORMS.get(word) ?? word);
  const words = full.match(WORDS) ?? [];
  return { full, words, singulars: words.map(singular) };
}

// The catalog's names are read once, not on every letter typed.
const readNames = new Map();
function readName(name) {
  let read = readNames.get(name);
  if (!read) {
    read = readText(name);
    readNames.set(name, read);
  }
  return read;
}

function readTerm(term) {
  const read = readText((term || '').trim());
  return { ...read, tokens: read.full.split(/\s+/).filter(Boolean).map(readText) };
}

// The same search read more loosely (LOOSE_WORDS), or null when that changes nothing or leaves nothing.
function loosened(typed) {
  if (!typed.words.some((word) => LOOSE_WORDS.has(word))) return null;
  const loose = readTerm(typed.words.map((word) => LOOSE_WORDS.get(word) ?? word).join(' '));
  return loose.tokens.length === 0 ? null : loose;
}

// The exercises whose whole name is what was typed without its equipment: "Hammer Curl" for "Dumbbell Hammer Curl",
// which otherwise listed only Cross-Body Hammer Curl. ⚠️ Typing in the app only, not the server's copy (an AI app's
// tool, which stays as it is) nor the Watch's: it only ever adds a result, so cases.json holds for all three.
function namedWithout(exercises, typed) {
  const rest = typed.words.filter((_, i) => !EQUIPMENT_WORDS.has(typed.singulars[i]));
  if (rest.length === 0 || rest.length === typed.words.length) return [];
  const plain = readTerm(rest.join(' '));
  return exercises.filter((ex) => isWhole(ex.name, plain));
}

// How many of the name's words, from `start`, say what was typed, whatever the spacing: "pullups" and
// "pull ups" are both words 1-2 of "Pull-up". The last word may be half typed ("pullu"). 0 for no match.
function wordsMatched(name, typed, start) {
  const whole = typed.singulars.join('');
  const partial = typed.words.join('');
  if (!whole) return 0;
  // A plural inside a longer word: "chops" in "Woodchopper". Short ones would match anything.
  if (typed.words.length === 1 && whole.length > 3 && name.words[start].includes(whole)) return 1;
  let singulars = '';
  let words = '';
  for (let i = start; i < name.words.length; i++) {
    singulars += name.singulars[i];
    words += name.words[i];
    if (singulars === whole || words.startsWith(partial)) return i - start + 1;
    if (words.length > partial.length + 2) return 0;
  }
  return 0;
}

function says(name, typed) {
  return name.full.includes(typed.full) || name.words.some((_, i) => wordsMatched(name, typed, i) > 0);
}

function isWhole(text, typed) {
  const name = readName(text);
  return name.full === typed.full || (name.words.length > 0 && name.singulars.join('') === typed.singulars.join(''));
}

function rank(text, typed) {
  const name = readName(text);
  if (name.full.startsWith(typed.full) || wordsMatched(name, typed, 0)) return 0;
  if (says(name, typed)) return 1;
  if (typed.tokens.every((token) => says(name, token))) return 2;
  return null;
}

// Boolean form of the same ranking used by searchExercises -- for callers (History/PRs' filter
// bar) that only need "does this name match", not a ranked/sorted list. A blank term matches
// everything, so a caller can call this unconditionally without special-casing "no filter typed".
export function matchesSearch(name, term) {
  const typed = readTerm(term);
  return typed.tokens.length === 0 || rank(name, typed) !== null;
}

// Tiers 0-2 are the name (above), 3-5 the best-matching alias, 6 the name and aliases together ("seated
// dumbbell overhead press" when no one name has every word), 7-9 the main muscles' names. Above
// them all: the exercise whose whole name is what was typed, then the one whose whole other name is.
// Another name like "Squat" or "Bench" sits on the common version (Barbell Back Squat), so typing the
// plain word lists that one first and its variations below it.
const EXACT_NAME_TIER = -2;
const EXACT_ALIAS_TIER = -1;
const ALIAS_TIER = 3;
const TOGETHER_TIER = 6;
const MUSCLE_TIER = 7;

function bestOf(names, typed) {
  let best = null;
  for (const name of names) {
    const tier = rank(name, typed);
    if (tier !== null && (best === null || tier < best)) best = tier;
  }
  return best;
}

function rankExercise(ex, typed) {
  const aliases = aliasesOf(ex);
  if (isWhole(ex.name, typed)) return EXACT_NAME_TIER;
  if (aliases.some((alias) => isWhole(alias, typed))) return EXACT_ALIAS_TIER;
  const byName = rank(ex.name, typed);
  if (byName !== null) return byName;
  const byAlias = bestOf(aliases, typed);
  if (byAlias !== null) return ALIAS_TIER + byAlias;
  const names = [ex.name, ...aliases].map(readName);
  if (typed.tokens.every((token) => names.some((name) => says(name, token)))) return TOGETHER_TIER;
  const muscles = (Array.isArray(ex.primaryMuscles) ? ex.primaryMuscles : []).map(muscleName).filter(Boolean);
  const byMuscle = bestOf(muscles, typed);
  return byMuscle === null ? null : MUSCLE_TIER + byMuscle;
}

function aliasesOf(ex) {
  return Array.isArray(ex.aliases) ? ex.aliases : [];
}

// How many words a name has. Within a tier the shorter name is the plainer exercise ("Leg Press"
// before "Horizontal Leg Press"), so a variation never pushes down the one it varies.
function wordCount(name) {
  return name.trim().split(/\s+/).length;
}

// Returns exercises from `catalog` whose name matches every whitespace-separated token in
// `term` (in any order), ranked best-first: exact-prefix, then contiguous substring, then
// scattered tokens -- then the same three against an alias, then against a main muscle. A whole
// name, then a whole alias, comes before all of them. Ties go to the name with fewer words, then
// alphabetically. Never caps the result count. Only when all of that finds nothing are words like
// "alternating" left out and the search made again.
//
// A household's own exercise hides a library exercise of the same name (case-insensitively, as SQL
// Server compares names). That happens when the library gains an exercise a household had already
// made for itself (V98): their row holds their History, and two identical names in one list cannot
// be told apart. It is the same preference creating one applies (utils/exerciseDuplicates.js): own
// account first. Search only -- the library row is untouched and still reachable wherever it is
// already in someone's list.
export function searchExercises(catalog, term) {
  const typed = readTerm(term);
  if (typed.tokens.length === 0) return [];

  const exercises = searchable(catalog);
  const found = withPlainName(ranked(exercises, typed), exercises, typed);
  if (found.length > 0) return found;
  const loose = loosened(typed);
  return loose ? ranked(exercises, loose) : [];
}

// Below the names that say all of it, above a match by another name or a muscle. Nothing to add when a whole name is
// already what was typed.
function withPlainName(found, exercises, typed) {
  const tiers = found.map((ex) => rankExercise(ex, typed));
  if (tiers[0] < 0) return found;
  const plain = namedWithout(exercises, typed).filter((ex) => rank(ex.name, typed) === null);
  const names = tiers.filter((tier) => tier < ALIAS_TIER).length;
  return [...found.slice(0, names), ...plain, ...found.slice(names).filter((ex) => !plain.includes(ex))];
}

function ranked(exercises, typed) {
  return exercises
    .map((ex) => ({ ex, tier: rankExercise(ex, typed), words: wordCount(ex.name) }))
    .filter(({ tier }) => tier !== null)
    .sort((a, b) => a.tier - b.tier || a.words - b.words || a.ex.name.localeCompare(b.ex.name))
    .map(({ ex }) => ex);
}

// Everything searchExercises can find, A-Z: what the Log tab's search screen lists before anything
// is typed, so the whole library can be browsed. Alphabetical, never by use, for the reason the
// picker is never reordered (log-screen.md): a position that is the same on every visit can be
// learned. The same rows a search draws from, so typing only ever narrows this list.
export function allSearchableExercises(catalog) {
  return searchable(catalog).sort((a, b) => a.name.localeCompare(b.name));
}

// The catalog minus a library row hidden by the household's own exercise of the same name (see
// searchExercises).
export function searchable(catalog) {
  const ownNames = new Set(catalog.filter((ex) => ex.isGlobal === false).map((ex) => ex.name.toLowerCase()));
  return catalog.filter((ex) => !(ex.isGlobal && ownNames.has(ex.name.toLowerCase())));
}

// Why a search result is there, when its NAME is not the reason -- shown under the name, because a
// result with nothing highlighted otherwise looks arbitrary. "Also called OHP" for an alias match,
// "Works Chest" for a muscle match, null for a name match.
export function matchReason(ex, term) {
  let typed = readTerm(term);
  if (typed.tokens.length === 0) return null;
  // The reading that found it: as typed, or without "alternating" and the like.
  if (rankExercise(ex, typed) === null) typed = loosened(typed) ?? typed;
  if (rank(ex.name, typed) !== null) return null;
  const aliases = aliasesOf(ex);
  const alias = aliases
    .map((a) => ({ a, tier: rank(a, typed) }))
    .filter(({ tier }) => tier !== null)
    .sort((x, y) => x.tier - y.tier)[0];
  if (alias) return `Also called ${alias.a}`;
  // The name and other names together: the other name with the words the name lacks.
  const missing = typed.tokens.filter((token) => !says(readName(ex.name), token));
  const found = (a) => missing.filter((token) => says(readName(a), token)).length;
  if (missing.every((token) => aliases.some((a) => says(readName(a), token)))) {
    return `Also called ${aliases.reduce((best, a) => (found(a) > found(best) ? a : best))}`;
  }
  const muscle = (Array.isArray(ex.primaryMuscles) ? ex.primaryMuscles : [])
    .map(muscleName)
    .filter(Boolean)
    .find((m) => rank(m, typed) !== null);
  return muscle ? `Works ${muscle}` : null;
}

// The one line under a search result's name (components/shared/ExerciseSearchResults.jsx), in
// order:
//   1. For a household's own exercise, who made it: "Created by you" / "Created by Sam" -- the
//      Configure sheet's own wording (ConfigureExerciseModal's badge). Its picture is the dumbbell,
//      which is also what a LIBRARY exercise shows when its picture can't load, so the picture
//      can't say this; the line can. Nothing when no creator is known (a null name: a revoked
//      login, an old row, a catalog cached before the field) -- never "null", never a guess.
//   2. Why it matched, when its NAME is not the reason ("Also called OHP", "Works Chest") --
//      a result with nothing highlighted otherwise looks arbitrary (matchReason, above).
//      Otherwise the muscles it mainly works ("Chest, Triceps"): what someone scanning the list is
//      choosing between. At most three, so it stays one line on an iPhone.
//   3. "Timed" when it is held for time rather than counted in reps -- the one fact about an
//      exercise its name and picture often don't say.
// Joined by " · ". Nothing at all when there is nothing to say, rather than a filler line.
//
// ⚠️ Never put the exercise's NAME (or any other exercise's) in this line: Playwright's getByText
// matches substrings, and specs find these rows by name. "Created by ..." is safe beside the specs
// that look for it because they scope to the Configure dialog.
export function detailLine(ex, term) {
  const creator = ex.isGlobal === false ? createdByLabel(ex) : '';
  const reason = matchReason(ex, term);
  const muscles = exerciseMuscles(ex).primary.slice(0, 3).map(muscleName).filter(Boolean).join(', ');
  const main = reason ?? muscles;
  // "Time", the plan's word for these exercises; "Timed" is kept for Phase 3's timed routines.
  const timed = ex.trackingType === 'duration' ? 'Time' : '';
  return [creator, main, timed].filter(Boolean).join(' · ');
}

function createdByLabel(ex) {
  if (ex.createdByYou === true) return 'Created by you';
  const name = typeof ex.createdByName === 'string' ? ex.createdByName.trim() : '';
  return name ? `Created by ${name}` : '';
}

// Splits `name` into segments for highlighting, marking the parts that match any token of
// `term`. Case- and accent-insensitive; matches are found independently per token against the
// folded name, then mapped back onto the original so the rendered text keeps its real casing and
// accents.
//
// Folding can change a string's length (a name typed with separate combining accents loses them),
// so the folded text is built one character at a time with each folded character pointing back at
// the original position it came from. Indexing the folded string straight into the original would
// shift every highlight after the first accent.
export function highlightMatches(name, term) {
  const { tokens } = readTerm(term);
  if (tokens.length === 0) return [{ text: name, matched: false }];

  let folded = '';
  const origin = []; // folded index -> original index
  for (let i = 0; i < name.length; ) {
    const cp = name.codePointAt(i);
    const width = cp > 0xffff ? 2 : 1;
    const piece = foldForSearch(name.slice(i, i + width));
    for (let k = 0; k < piece.length; k++) origin.push(i);
    folded += piece;
    i += width;
  }
  origin.push(name.length);

  const matchedMask = new Array(name.length).fill(false);
  for (const token of tokens) {
    let from = 0;
    let idx;
    if (!folded.includes(token.full)) markWords(name, token, matchedMask);
    while ((idx = folded.indexOf(token.full, from)) !== -1) {
      const start = origin[idx];
      // Through the end of the last matched character, so a combining accent after it stays with it.
      const lastStart = origin[idx + token.full.length - 1];
      let end = origin.findIndex((o, f) => f >= idx + token.full.length && o > lastStart);
      end = end === -1 ? name.length : origin[end];
      for (let i = start; i < end; i++) matchedMask[i] = true;
      from = idx + token.full.length;
    }
  }

  const segments = [];
  let i = 0;
  while (i < name.length) {
    const matched = matchedMask[i];
    let j = i;
    while (j < name.length && matchedMask[j] === matched) j++;
    segments.push({ text: name.slice(i, j), matched });
    i = j;
  }
  return segments;
}

// A word that matched without its letters being there as typed ("pullups" in "Pull-up") is marked whole.
function markWords(name, token, matchedMask) {
  const places = [...name.matchAll(/[\p{L}\p{N}\p{M}'\u2019]+/gu)];
  const read = readName(name);
  if (places.length !== read.words.length) return; // a mark can't be placed: leave it plain
  for (let i = 0; i < places.length; i++) {
    const count = wordsMatched(read, token, i);
    if (count === 0) continue;
    const last = places[i + count - 1];
    matchedMask.fill(true, places[i].index, last.index + last[0].length);
  }
}
