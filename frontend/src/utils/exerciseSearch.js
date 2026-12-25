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
// ⚠️ The server has a copy of the name and other-name rules (backend ExerciseSearch.java), so an AI
// app asking Huddle finds what typing here finds. Change both together:
// shared/exercise-search/cases.json is checked by this file's tests and by ExerciseSearchCasesTest.

function tokensOf(term) {
  return foldForSearch(term.trim()).split(/\s+/).filter(Boolean);
}

function rank(name, rawTerm, tokens) {
  const lowerName = foldForSearch(name);
  if (lowerName.startsWith(rawTerm)) return 0;
  if (lowerName.includes(rawTerm)) return 1;
  if (tokens.every((t) => lowerName.includes(t))) return 2;
  return null;
}

// Boolean form of the same ranking used by searchExercises -- for callers (History/PRs' filter
// bar) that only need "does this name match", not a ranked/sorted list. A blank term matches
// everything, so a caller can call this unconditionally without special-casing "no filter typed".
export function matchesSearch(name, term) {
  const rawTerm = foldForSearch((term || '').trim());
  if (!rawTerm) return true;
  return rank(name, rawTerm, tokensOf(term)) !== null;
}

// Tiers 0-2 are the name (above), 3-5 the best-matching alias, 6-8 the main muscles' names. Above
// them all: the exercise whose whole name is what was typed, then the one whose whole other name is.
// Another name like "Squat" or "Bench" sits on the common version (Barbell Back Squat), so typing the
// plain word lists that one first and its variations below it.
const EXACT_NAME_TIER = -2;
const EXACT_ALIAS_TIER = -1;
const ALIAS_TIER = 3;
const MUSCLE_TIER = 6;

function bestOf(names, rawTerm, tokens) {
  let best = null;
  for (const name of names) {
    const tier = rank(name, rawTerm, tokens);
    if (tier !== null && (best === null || tier < best)) best = tier;
  }
  return best;
}

function rankExercise(ex, rawTerm, tokens) {
  const aliases = Array.isArray(ex.aliases) ? ex.aliases : [];
  if (foldForSearch(ex.name) === rawTerm) return EXACT_NAME_TIER;
  if (aliases.some((alias) => foldForSearch(alias) === rawTerm)) return EXACT_ALIAS_TIER;
  const byName = rank(ex.name, rawTerm, tokens);
  if (byName !== null) return byName;
  const byAlias = bestOf(aliases, rawTerm, tokens);
  if (byAlias !== null) return ALIAS_TIER + byAlias;
  const muscles = (Array.isArray(ex.primaryMuscles) ? ex.primaryMuscles : []).map(muscleName).filter(Boolean);
  const byMuscle = bestOf(muscles, rawTerm, tokens);
  return byMuscle === null ? null : MUSCLE_TIER + byMuscle;
}

// How many words a name has. Within a tier the shorter name is the plainer exercise ("Leg Press"
// before "Horizontal Leg Press"), so a variation never pushes down the one it varies.
function wordCount(name) {
  return tokensOf(name).length;
}

// Returns exercises from `catalog` whose name matches every whitespace-separated token in
// `term` (in any order), ranked best-first: exact-prefix, then contiguous substring, then
// scattered tokens -- then the same three against an alias, then against a main muscle. A whole
// name, then a whole alias, comes before all of them. Ties go to the name with fewer words, then
// alphabetically. Never caps the result count.
//
// A household's own exercise hides a library exercise of the same name (case-insensitively, as SQL
// Server compares names). That happens when the library gains an exercise a household had already
// made for itself (V98): their row holds their History, and two identical names in one list cannot
// be told apart. It is the same preference creating one applies (utils/exerciseDuplicates.js): own
// account first. Search only -- the library row is untouched and still reachable wherever it is
// already in someone's list.
export function searchExercises(catalog, term) {
  const rawTerm = foldForSearch(term.trim());
  if (!rawTerm) return [];
  const tokens = tokensOf(term);

  return searchable(catalog)
    .map((ex) => ({ ex, tier: rankExercise(ex, rawTerm, tokens), words: wordCount(ex.name) }))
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
  const rawTerm = foldForSearch((term || '').trim());
  if (!rawTerm) return null;
  const tokens = tokensOf(term);
  if (rank(ex.name, rawTerm, tokens) !== null) return null;
  const aliases = Array.isArray(ex.aliases) ? ex.aliases : [];
  const alias = aliases
    .map((a) => ({ a, tier: rank(a, rawTerm, tokens) }))
    .filter(({ tier }) => tier !== null)
    .sort((x, y) => x.tier - y.tier)[0];
  if (alias) return `Also called ${alias.a}`;
  const muscle = (Array.isArray(ex.primaryMuscles) ? ex.primaryMuscles : [])
    .map(muscleName)
    .filter(Boolean)
    .find((m) => rank(m, rawTerm, tokens) !== null);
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
  const tokens = tokensOf(term);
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
    while ((idx = folded.indexOf(token, from)) !== -1) {
      const start = origin[idx];
      // Through the end of the last matched character, so a combining accent after it stays with it.
      const lastStart = origin[idx + token.length - 1];
      let end = origin.findIndex((o, f) => f >= idx + token.length && o > lastStart);
      end = end === -1 ? name.length : origin[end];
      for (let i = start; i < end; i++) matchedMask[i] = true;
      from = idx + token.length;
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
