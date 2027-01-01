import { describe, expect, it } from 'vitest';
import shared from '../../../shared/exercise-search/cases.json';
import { allSearchableExercises, highlightMatches, matchesSearch, matchReason, searchExercises } from './exerciseSearch';

const catalog = [
  { id: 1, name: 'Barbell Back Squat' },
  { id: 2, name: 'Barbell Bench Press' },
  { id: 3, name: 'Goblet Squat' },
  { id: 4, name: 'Squat' },
  { id: 5, name: 'Overhead Press' },
];

describe('searchExercises', () => {
  it('matches a reordered multi-word query against a name containing both tokens', () => {
    const results = searchExercises(catalog, 'barbell squat');
    expect(results.map((e) => e.name)).toContain('Barbell Back Squat');
  });

  it('matches a single-token substring', () => {
    const results = searchExercises(catalog, 'press');
    expect(results.map((e) => e.name).sort()).toEqual(['Barbell Bench Press', 'Overhead Press']);
  });

  it('returns nothing when no exercise contains all tokens', () => {
    expect(searchExercises(catalog, 'barbell deadlift')).toEqual([]);
  });

  it('returns an empty array for a blank query', () => {
    expect(searchExercises(catalog, '   ')).toEqual([]);
  });

  it('ranks exact-prefix matches above contiguous-substring matches, above scattered-token matches', () => {
    const results = searchExercises(catalog, 'squat');
    // "Squat" is exactly what was typed; "Barbell Back Squat" and "Goblet Squat" only contain it, and
    // within a tier the name with fewer words goes first.
    expect(results.map((e) => e.name)).toEqual(['Squat', 'Goblet Squat', 'Barbell Back Squat']);
  });

  it('ranks a scattered-token match below a contiguous-substring match', () => {
    // "barbell squat" is not a contiguous substring of "Barbell Back Squat" (tier 2), but
    // exact would be tier 0/1 -- verify a case where only scattered matching applies.
    const results = searchExercises(catalog, 'barbell squat');
    expect(results.map((e) => e.name)).toEqual(['Barbell Back Squat', 'Squat']); // Squat itself: below
  });
});

// "Dumbbell Hammer Curl" found only Preacher Hammer Curl, and plain Hammer Curl was in the list all along (JRN-F9).
describe('a word for the equipment that the exercise’s name leaves out', () => {
  const names = (term) => searchExercises([
    { id: 1, name: 'Hammer Curl' },
    { id: 2, name: 'Preacher Hammer Curl', aliases: ['Dumbbell Preacher Hammer Curl'] },
    { id: 3, name: 'Dumbbell Cross-Body Hammer Curl' },
    { id: 4, name: 'Lat Pulldown' },
    { id: 5, name: 'Row' },
    { id: 6, name: 'Dumbbell Row' },
    { id: 7, name: 'Band Row' },
  ], term).map((e) => e.name);

  it('finds the plain one too, below the names that say all of it', () => {
    expect(names('Dumbbell Hammer Curl')).toEqual(['Dumbbell Cross-Body Hammer Curl', 'Hammer Curl', 'Preacher Hammer Curl']);
    expect(names('db hammer curls')).toContain('Hammer Curl');
    expect(names('Cable Lat Pulldown')).toEqual(['Lat Pulldown']);
  });

  it('adds nothing where a whole name is what was typed, or equipment is all that was typed', () => {
    expect(names('dumbbell row')).toEqual(['Dumbbell Row']);
    expect(names('dumbbell')).not.toContain('Row');
  });
});

describe('highlightMatches', () => {
  it('marks the matched substring and leaves the rest unmarked', () => {
    expect(highlightMatches('Barbell Back Squat', 'back')).toEqual([
      { text: 'Barbell ', matched: false },
      { text: 'Back', matched: true },
      { text: ' Squat', matched: false },
    ]);
  });

  it('marks multiple non-adjacent token matches independently', () => {
    expect(highlightMatches('Barbell Back Squat', 'barbell squat')).toEqual([
      { text: 'Barbell', matched: true },
      { text: ' Back ', matched: false },
      { text: 'Squat', matched: true },
    ]);
  });

  it('returns the whole name unmatched for a blank query', () => {
    expect(highlightMatches('Barbell Back Squat', '')).toEqual([{ text: 'Barbell Back Squat', matched: false }]);
  });
});

describe('a household exercise with a library name', () => {
  // The library gained "Zottman Curl" (V98) after this household had made its own.
  const catalog = [
    { id: 1, name: 'Zottman Curl', isGlobal: true, primaryMuscles: ['biceps'] },
    { id: 900, name: 'zottman curl', isGlobal: false },
    { id: 2, name: 'Spider Curl', isGlobal: true, primaryMuscles: ['biceps'] },
  ];

  it('shows the household’s own row, not both', () => {
    expect(searchExercises(catalog, 'zottman').map((e) => e.id)).toEqual([900]);
  });

  it('leaves every other library exercise alone', () => {
    expect(searchExercises(catalog, 'curl').map((e) => e.id)).toEqual([2, 900]);
  });

  it('shows the library row when the household has no twin', () => {
    expect(searchExercises(catalog.filter((e) => e.id !== 900), 'zottman').map((e) => e.id)).toEqual([1]);
  });
  it('the A-Z list (nothing typed) hides the same library twin', () => {
    expect(allSearchableExercises(catalog).map((e) => e.id)).toEqual([2, 900]);
  });
});

describe('allSearchableExercises', () => {
  it('lists the whole catalog A-Z, whatever order it arrives in, without touching the original', () => {
    const catalog = [
      { id: 3, name: 'Zercher Squat', isGlobal: true },
      { id: 1, name: 'arnold press', isGlobal: false },
      { id: 2, name: 'Bench Press', isGlobal: true },
    ];
    expect(allSearchableExercises(catalog).map((e) => e.name)).toEqual(['arnold press', 'Bench Press', 'Zercher Squat']);
    expect(catalog.map((e) => e.id)).toEqual([3, 1, 2]);
  });

  it('is everything a search can find, so typing only ever narrows it', () => {
    const catalog = [
      { id: 1, name: 'Bench Press', isGlobal: true, primaryMuscles: ['chest'] },
      { id: 2, name: 'Cable Fly', isGlobal: true, aliases: ['Pec Fly'], primaryMuscles: ['chest'] },
      { id: 3, name: 'Back Squat', isGlobal: true },
    ];
    const all = new Set(allSearchableExercises(catalog));
    for (const term of ['b', 'press', 'pec', 'chest', 'squat']) {
      for (const ex of searchExercises(catalog, term)) expect(all.has(ex)).toBe(true);
    }
  });
});

describe('searching by other names and by muscle', () => {
  const library = [
    { id: 1, name: 'Barbell Overhead Press', aliases: ['Military Press', 'OHP'], primaryMuscles: ['shoulders'] },
    { id: 2, name: 'Romanian Deadlift', aliases: ['RDL'], primaryMuscles: ['hamstrings', 'glutes'] },
    { id: 3, name: 'Cable Chest Fly', aliases: [], primaryMuscles: ['chest'] },
    { id: 4, name: 'Barbell Bench Press', aliases: ['Bench'], primaryMuscles: ['chest'] },
    { id: 5, name: 'Military Press Machine', primaryMuscles: ['shoulders'] },
    // A catalog row cached before aliases and muscles existed.
    { id: 6, name: 'Arnold Press' },
  ];

  it('finds an exercise by an abbreviation', () => {
    expect(searchExercises(library, 'ohp').map((e) => e.id)).toEqual([1]);
    expect(searchExercises(library, 'rdl').map((e) => e.id)).toEqual([2]);
  });

  it('ranks a name match above a partial alias match, and a whole alias above both', () => {
    expect(searchExercises(library, 'military').map((e) => e.id)).toEqual([5, 1]);
    expect(searchExercises(library, 'military press').map((e) => e.id)).toEqual([1, 5]);
  });

  it('finds what mainly works a muscle, after anything named for it', () => {
    expect(searchExercises(library, 'chest').map((e) => e.id)).toEqual([3, 4]);
    expect(searchExercises(library, 'hamstrings').map((e) => e.id)).toEqual([2]);
  });

  it('says why a result is there when its name is not the reason', () => {
    expect(matchReason(library[0], 'ohp')).toBe('Also called OHP');
    expect(matchReason(library[3], 'chest')).toBe('Works Chest');
    expect(matchReason(library[2], 'chest')).toBeNull();
    expect(matchReason(library[5], 'arnold')).toBeNull();
  });

  it('treats a row with no aliases or muscles as matching on its name alone', () => {
    expect(searchExercises(library, 'arnold').map((e) => e.id)).toEqual([6]);
    expect(searchExercises(library, 'shoulders').map((e) => e.id)).toEqual([1, 5]);
  });
});

// Duet, 2026-12-18: "emile" didn't find "Émile".
describe('accents', () => {
  it('finds an accented name from plain letters, and the other way round', () => {
    const catalog = [{ id: 1, name: 'Émile Press' }, { id: 2, name: 'Creme Curl' }];
    expect(searchExercises(catalog, 'emile').map((e) => e.id)).toEqual([1]);
    expect(searchExercises(catalog, 'crème').map((e) => e.id)).toEqual([2]);
  });

  it('highlights the accented letters themselves, keeping them as written', () => {
    expect(highlightMatches('Émile Press', 'emile')).toEqual([
      { text: 'Émile', matched: true },
      { text: ' Press', matched: false },
    ]);
  });

  it('keeps highlights in place after a separate accent mark', () => {
    // "E" + a combining acute: two characters that fold to one.
    expect(highlightMatches('E\u0301mile Press', 'press')).toEqual([
      { text: 'E\u0301mile ', matched: false },
      { text: 'Press', matched: true },
    ]);
    expect(highlightMatches('E\u0301mile Press', 'e')).toEqual([
      { text: 'E\u0301', matched: true },
      { text: 'mil', matched: false },
      { text: 'e', matched: true },
      { text: ' Pr', matched: false },
      { text: 'e', matched: true },
      { text: 'ss', matched: false },
    ]);
  });
});

// Nate, 2026-12-27: "squats", "lunges" and "pushups" found nothing.
describe('plurals, spacing and short forms', () => {
  const pressed = {
    id: 1,
    name: 'Dumbbell Overhead Press',
    aliases: ['DB Shoulder Press', 'Seated Dumbbell Press'],
    primaryMuscles: ['shoulders'],
  };

  it('marks the whole word it matched when the letters are not there as typed', () => {
    expect(highlightMatches('Neutral-Grip Pull-up', 'pullups')).toEqual([
      { text: 'Neutral-Grip ', matched: false },
      { text: 'Pull-up', matched: true },
    ]);
    expect(highlightMatches('Farmer’s Carry', 'farmers')).toEqual([
      { text: 'Farmer’s', matched: true },
      { text: ' Carry', matched: false },
    ]);
    expect(highlightMatches('Dumbbell Row', 'db')).toEqual([
      { text: 'Dumbbell', matched: true },
      { text: ' Row', matched: false },
    ]);
  });

  it('finds an exercise when no one of its names has every word, and says which other name helped', () => {
    expect(searchExercises([pressed], 'seated dumbbell overhead press')).toEqual([pressed]);
    expect(matchReason(pressed, 'seated dumbbell overhead press')).toBe('Also called Seated Dumbbell Press');
  });

  it('still says a muscle is the reason when no name has the word', () => {
    expect(matchReason(pressed, 'shoulders')).toBe('Also called DB Shoulder Press');
    expect(matchReason({ ...pressed, aliases: [] }, 'shoulders')).toBe('Works Shoulders');
  });

  it('leaves out a word like "alternating" only when nothing has it, and still says why it matched', () => {
    const catalog = [pressed, { id: 2, name: 'Standing Calf Raise' }, { id: 3, name: 'Calf Raise Hold' }];
    expect(searchExercises(catalog, 'alternating seated dumbbell press')).toEqual([pressed]);
    expect(matchReason(pressed, 'alternating seated dumbbell press')).toBe('Also called Seated Dumbbell Press');
    expect(matchReason(pressed, 'alternating dumbbell press')).toBeNull();
    expect(searchExercises(catalog, 'standing calf raise')).toEqual([catalog[1]]);
  });

  it('finds an exercise at every letter on the way to its plural', () => {
    const catalog = [{ id: 1, name: 'Pull-up' }];
    for (let i = 1; i <= 'pullups'.length; i++) {
      expect(searchExercises(catalog, 'pullups'.slice(0, i))).toHaveLength(1);
    }
  });
});

// The same cases the server's and the Watch's copies of this rule are checked against, so asking an AI
// app or the Watch finds what typing here finds. Change a case only together with every copy.
describe('the cases shared with the server', () => {
  for (const c of shared.search) {
    it(`finds ${JSON.stringify(c.expect)} for ${JSON.stringify(c.term)}`, () => {
      expect(searchExercises(shared.catalog, c.term).map((ex) => ex.name)).toEqual(c.expect);
    });
  }
  for (const c of shared.filter) {
    it(`filters ${JSON.stringify(c.name)} by ${JSON.stringify(c.term)}`, () => {
      expect(matchesSearch(c.name, c.term)).toBe(c.matches);
    });
  }
});
