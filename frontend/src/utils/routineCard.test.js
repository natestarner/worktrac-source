import { describe, expect, it } from 'vitest';
import {
  drawingGroups,
  drawingsLabel,
  exerciseCount,
  filterRoutines,
  initialsOf,
  keepNumbersWithWords,
  lastDoneLine,
  routineMeta,
  routineSortLabel,
  routineWho,
  sortRoutines,
} from './routineCard';

// The routines list hand-off (loop 1, Dec 20, 2026): what a routine card says.

const NBSP = '\u00a0';
const step = (exerciseId, exerciseName, extra = {}) => ({ exerciseId, exerciseName, ...extra });
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const NOW = new Date(2026, 11, 20, 18); // Sun Dec 20, 2026, 6 pm local

describe('exerciseCount', () => {
  it('counts an exercise used twice once', () => {
    expect(exerciseCount({ exercises: [step(1, 'Run'), step(2, 'Plank'), step(1, 'Run')] })).toBe(2);
    expect(exerciseCount({})).toBe(0);
  });
});

describe('routineMeta', () => {
  it('says the count and Self-paced on a standard routine, never rounds (they are not played there)', () => {
    expect(routineMeta({ rounds: 3, exercises: [step(1, 'Bench'), step(2, 'Row')] })).toBe(`2${NBSP}exercises · Self-paced`);
    expect(routineMeta({ exercises: [step(1, 'Bench')] })).toBe(`1${NBSP}exercise · Self-paced`);
  });

  it('counts supersets and circuits in the same words, self-paced or timed (Nate, 2026-12-29)', () => {
    const circuits = [{ id: 1, rounds: 1 }, { id: 2, rounds: 3 }, { id: 3, rounds: 2 }];
    const exercises = [1, 2, 2, 3, 3, 3].map((circuitId, i) => step(i + 1, `E${i}`, { circuitId }));
    expect(routineMeta({ routineType: 'standard', circuits, exercises })).toBe(`6${NBSP}exercises · Self-paced · 1${NBSP}superset · 1${NBSP}circuit`);
    expect(routineMeta({ routineType: 'timed', circuits, exercises })).toContain(`1${NBSP}superset · 1${NBSP}circuit`);
  });

  it('leads a timed routine with its length, then Timed, the count and the rounds', () => {
    const timed = {
      routineType: 'timed',
      rounds: 3,
      exercises: [step(1, 'Run', { stepMode: 'countdown', durationSeconds: 60 })],
    };
    expect(routineMeta(timed)).toBe(`About${NBSP}3${NBSP}min · Timed · 1${NBSP}exercise · 3${NBSP}rounds`);
  });

  it('says "All until done" when nothing counts down', () => {
    const timed = { routineType: 'timed', exercises: [step(1, 'Plank', { stepMode: 'until_done' })] };
    expect(routineMeta(timed)).toBe(`All until done · Timed · 1${NBSP}exercise`);
  });
});

describe('keepNumbersWithWords', () => {
  it('holds a number, or "About", to the word after it', () => {
    expect(keepNumbersWithWords('About 20 min · 6 exercises · 3 rounds')).toBe(
      `About${NBSP}20${NBSP}min · 6${NBSP}exercises · 3${NBSP}rounds`,
    );
    expect(keepNumbersWithWords('rests until ready')).toBe(`rests${NBSP}until${NBSP}ready`);
  });
});

describe('routineWho', () => {
  it('names who manages a family routine, unless it is you', () => {
    expect(routineWho({ family: true, managedByName: 'Nate', managedByYou: false })).toBe('Managed by Nate');
    expect(routineWho({ family: true, managedByName: 'Nate', managedByYou: true })).toBeNull();
    // A list cached before managedByYou existed shows the name it always showed.
    expect(routineWho({ family: true, managedByName: 'Nate' })).toBe('Managed by Nate');
  });

  it('still says where a routine came from once it is a family one', () => {
    const added = { sourceName: 'Huddle', managedByName: 'Nate' };
    expect(routineWho(added)).toBe('From Huddle · your copy');
    expect(routineWho({ ...added, family: true, managedByYou: true })).toBe('From Huddle');
    expect(routineWho({ ...added, family: true, managedByYou: false })).toBe('From Huddle · Managed by Nate');
    expect(routineWho({ ...added, family: true, managedByName: null })).toBe('From Huddle');
  });

  it('names the trainer who assigned it, and nobody for a name the server could not resolve', () => {
    expect(routineWho({ assignedByName: 'Riley' })).toBe('From Riley');
    expect(routineWho({ assignedByName: null })).toBeNull();
    expect(routineWho({ family: true, managedByName: null })).toBeNull();
  });
});

describe('lastDoneLine', () => {
  it('says not done yet, and a count with no date as just the count', () => {
    expect(lastDoneLine({ timesDone: 0 }, NOW)).toEqual({ text: 'Not done yet', today: false });
    expect(lastDoneLine({ timesDone: 4 }, NOW)).toEqual({ text: 'Done 4 times', today: false });
  });

  it('says "Done today", marked for the green', () => {
    expect(lastDoneLine({ timesDone: 2, lastDoneAt: at(2026, 12, 20, 7) }, NOW)).toEqual({ text: 'Done today', today: true });
  });

  it('says "Started today", in grey, when it was stopped early, and nothing else of another day', () => {
    expect(lastDoneLine({ timesDone: 2, lastDoneAt: at(2026, 12, 20, 7) }, NOW, true)).toEqual({ text: 'Started today', today: false });
    expect(lastDoneLine({ timesDone: 1, lastDoneAt: at(2026, 12, 19) }, NOW, true).text).toBe('Done once · yesterday');
  });

  it('names the weekday within six days, the date this year, and the year before it', () => {
    expect(lastDoneLine({ timesDone: 12, lastDoneAt: at(2026, 12, 14) }, NOW).text).toBe(`Done 12${NBSP}times · last${NBSP}Mon`);
    expect(lastDoneLine({ timesDone: 1, lastDoneAt: at(2026, 12, 3) }, NOW).text).toBe(`Done once · last${NBSP}Dec${NBSP}3`);
    expect(lastDoneLine({ timesDone: 1, lastDoneAt: at(2025, 12, 3) }, NOW).text).toBe(
      `Done once · last${NBSP}Dec${NBSP}3,${NBSP}2025`,
    );
  });

  it('says yesterday, not the weekday it was', () => {
    expect(lastDoneLine({ timesDone: 1, lastDoneAt: at(2026, 12, 19) }, NOW).text).toBe('Done once · yesterday');
  });

  // Duet, round 2: at 320px "last" wrapped away from its day.
  it('never splits "last" from its day', () => {
    const { text } = lastDoneLine({ timesDone: 1, lastDoneAt: at(2026, 12, 17) }, NOW);
    expect(text.split(' · ')[1]).toBe(`last${NBSP}Thu`);
  });
});

describe('drawingGroups and drawingsLabel', () => {
  it('shows each exercise once, in play order, in one group on a standard routine', () => {
    const routine = { rounds: 3, exercises: [step(1, 'Run'), step(2, 'Plank'), step(1, 'Run')] };
    expect(drawingGroups(routine)).toEqual([
      { key: 'circuit-only', items: [{ exerciseId: 1, name: 'Run' }, { exerciseId: 2, name: 'Plank' }], repeats: null },
    ]);
    expect(drawingsLabel(routine)).toBe('2 exercises: Run, Plank');
  });

  it('splits a timed routine into warm-up, workout and cool-down, with the workout\'s rounds', () => {
    const routine = {
      routineType: 'timed',
      rounds: 3,
      exercises: [
        step(1, 'Jumping Jack', { section: 'warmup' }),
        step(2, 'Push-up'),
        step(3, 'Air Squat'),
        step(4, "Child's Pose", { section: 'cooldown' }),
      ],
    };
    const groups = drawingGroups(routine);
    expect(groups.map((g) => [g.key, g.items.length, g.repeats])).toEqual([
      ['warmup', 1, null],
      ['circuit-only', 2, 3],
      ['cooldown', 1, null],
    ]);
  });

  it('sets a warm-up and a cool-down apart on a self-paced routine too', () => {
    const exercises = [step(1, 'Bike', { section: 'warmup' }), step(2, 'Squat'), step(3, 'Row'), step(4, 'Stretch', { section: 'cooldown' })];
    expect(drawingGroups({ routineType: 'standard', rounds: 3, exercises }).map((g) => [g.key, g.items.length, g.repeats])).toEqual([
      ['warmup', 1, null],
      ['circuit-only', 2, null],
      ['cooldown', 1, null],
    ]);
  });

  it('marks what goes around alike in both kinds, and never one exercise for its own sets', () => {
    const circuits = [{ id: 1, rounds: 1 }, { id: 2, rounds: 3 }, { id: 3, rounds: 1 }];
    const exercises = [1, 2, 2, 3].map((circuitId, i) => step(i + 1, `E${i}`, { circuitId }));
    const shown = (routine) => drawingGroups(routine).map((g) => [g.items.length, g.repeats]);
    expect(shown({ routineType: 'standard', circuits, exercises })).toEqual([[1, null], [2, 3], [1, null]]);
    const ownSets = circuits.map((c) => ({ ...c, rounds: 3 }));
    expect(shown({ routineType: 'timed', circuits: ownSets, exercises })).toEqual([[1, null], [2, 3], [1, null]]);
  });

  it('marks no repeats on one round', () => {
    const routine = { routineType: 'timed', rounds: 1, exercises: [step(1, 'Run')] };
    expect(drawingGroups(routine)[0].repeats).toBeNull();
  });
});

describe('initialsOf', () => {
  it('takes the first letters of the first two words', () => {
    expect(initialsOf('Sled Push')).toBe('SP');
    expect(initialsOf('Burpees')).toBe('B');
    expect(initialsOf('Tire-Flip (heavy)')).toBe('TF');
    expect(initialsOf('')).toBe('');
  });
});

describe('sorting', () => {
  const a = { id: 1, name: 'Day 10', lastDoneAt: at(2026, 12, 1) };
  const b = { id: 2, name: 'day 2' };
  const c = { id: 3, name: 'Arms', lastDoneAt: at(2026, 12, 19) };

  it('keeps the person\'s own order by default', () => {
    expect(sortRoutines([a, b, c], 'own').map((r) => r.id)).toEqual([1, 2, 3]);
    expect(routineSortLabel('own')).toBe('Your order');
    expect(routineSortLabel('unknown')).toBe('Your order');
  });

  it('sorts by name ignoring case and reading numbers as numbers', () => {
    expect(sortRoutines([a, b, c], 'name').map((r) => r.name)).toEqual(['Arms', 'day 2', 'Day 10']);
  });

  it('puts the most recently done first and never-done last', () => {
    expect(sortRoutines([a, b, c], 'recent').map((r) => r.id)).toEqual([3, 1, 2]);
  });
});

// Duet loop 5, N6: the search replaced the Family / Timed / From a trainer chips, so it also matches
// the words on a card's tags.
describe('search', () => {
  const routines = [
    { id: 1, name: 'Family Legs', family: true },
    { id: 2, name: 'Morning Circuit', routineType: 'timed' },
    { id: 3, name: 'Client Starter', assignedByName: 'Riley' },
    { id: 4, name: 'Crème Brûlée Burner' },
  ];

  it('searches by name ignoring case and accents', () => {
    expect(filterRoutines(routines, { query: 'creme' }).map((r) => r.id)).toEqual([4]);
    expect(filterRoutines(routines, { query: 'CIRC' }).map((r) => r.id)).toEqual([2]);
    expect(filterRoutines(routines, { query: '   ' }).map((r) => r.id)).toEqual([1, 2, 3, 4]);
  });

  it("matches a card's tags: timed, self-paced, the household's word and a trainer's name", () => {
    expect(filterRoutines(routines, { query: 'timed' }).map((r) => r.id)).toEqual([2]);
    expect(filterRoutines(routines, { query: 'self-paced' }).map((r) => r.id)).toEqual([1, 3, 4]);
    expect(filterRoutines(routines, { query: 'group', familyWord: 'Group' }).map((r) => r.id)).toEqual([1]);
    expect(filterRoutines(routines, { query: 'family', familyWord: 'Group' }).map((r) => r.id)).toEqual([1]);
    expect(filterRoutines(routines, { query: 'riley' }).map((r) => r.id)).toEqual([3]);
  });

  it('then finds the ones with an exercise called that, after the ones named so', () => {
    const plank = [{ exerciseId: 9, exerciseName: 'Side Plank' }];
    const list = [{ id: 1, name: 'Core', exercises: plank }, { id: 2, name: 'Legs', exercises: [] }, { id: 3, name: 'Plank Day', exercises: [] }];
    expect(filterRoutines(list, { query: 'plank' }).map((r) => r.id)).toEqual([3, 1]);
  });

  it("matches the household's tags and Huddle's suggestion, unless it was taken off", () => {
    const plank = [{ exerciseId: 9 }];
    const tagged = [
      { id: 1, name: 'A', tags: ['Hotel room'], exercises: plank },
      { id: 2, name: 'B', exercises: plank },
      { id: 3, name: 'C', suggestedTagOff: true, exercises: plank },
    ];
    const exerciseOf = () => ({ id: 9, name: 'Plank', primaryMuscles: ['abs'] });
    expect(filterRoutines(tagged, { query: 'hotel', exerciseOf }).map((r) => r.id)).toEqual([1]);
    expect(filterRoutines(tagged, { query: 'core', exerciseOf }).map((r) => r.id)).toEqual([1, 2]);
  });
});
