import { describe, expect, it } from 'vitest';
import { programUpdateGroups } from './programUpdate';

const NOTHING = { added: 0, removed: 0, changed: 0, moved: 0, other: false };
const update = (over) => ({ version: 3, nameTo: null, timesFrom: 3, timesTo: null, noteChanged: false, workouts: [], reorderedWeeks: [], routines: [], ...over });
const said = (over) =>
  Object.fromEntries(programUpdateGroups(update(over)).map((g) => [g.kind, g.rows.map((r) => [r.name, ...r.details].join(': '))]));

describe('programUpdateGroups', () => {
  it('says nothing when nothing changed', () => {
    expect(programUpdateGroups(null)).toEqual([]);
    expect(programUpdateGroups(update())).toEqual([]);
  });

  it('puts one routine in several weeks on one row', () => {
    const added = (week, name = 'Core') => ({ kind: 'added', week, name });
    expect(said({ workouts: [added(1), added(2), added(3), added(2, 'Push'), added(2, 'Push')] })).toEqual({
      added: ['Core: Weeks 1, 2 and 3', 'Push: Week 2, 2 times'],
    });
  });

  it('says where a workout moved, and what took its place', () => {
    expect(
      said({
        workouts: [
          { kind: 'moved', week: 2, fromWeek: 1, name: 'Legs' },
          { kind: 'replaced', week: 1, name: 'Push', toName: 'Pull' },
          { kind: 'replaced', week: 2, name: 'Push', toName: 'Pull' },
          { kind: 'removed', week: 4, name: 'Core' },
        ],
        reorderedWeeks: [3],
      }),
    ).toEqual({
      moved: ['Legs: Week 1 to week 2', 'Week 3: In a new order'],
      changed: ['Push: Weeks 1 and 2: now Pull'],
      removed: ['Core: Week 4'],
    });
  });

  it('says a new cover photo, on the program and on a routine', () => {
    const { changed } = said({
      coverChanged: true,
      routines: [
        { name: 'Legs', edited: false, changes: { ...NOTHING, cover: true } },
        { name: 'Push', edited: false, changes: { ...NOTHING, changed: 1, cover: true } },
      ],
    });
    expect(changed).toEqual(['Cover photo: A new one.', 'Legs: A new cover photo', 'Push: 1 exercise changed, a new cover photo']);
  });

  it("counts a routine's changes, and says when they replace the person's own", () => {
    const { changed } = said({
      routines: [
        { name: 'Legs', edited: true, changes: { ...NOTHING, changed: 1, added: 2 } },
        { name: 'Push', edited: false, changes: { ...NOTHING, other: true } },
      ],
    });
    expect(changed).toEqual(['Legs: 1 exercise changed, 2 added: You’ve changed this one. Updating replaces your changes.', 'Push: How it plays']);
  });

  it('says a new name, note and times around', () => {
    expect(said({ nameTo: 'Stronger', noteChanged: true, timesFrom: 1, timesTo: 3 }).changed).toEqual([
      'Name: Now Stronger',
      expect.stringMatching(/^Times around: Once.*3 times$/),
      'Note: A new one.',
    ]);
  });

  it('says which weeks have other sets and reps', () => {
    expect(said({ targetWeeks: [4, 8] })).toEqual({ changed: ['Sets and reps: Weeks 4 and 8'] });
  });

  it('says what a week is called now, or that its note is new', () => {
    const weeks = [{ week: 4, name: 'Easy week', was: null }, { week: 5, name: 'Build', was: 'Build' }, { week: 6, name: null, was: 'Peak' }];
    expect(said({ weeks })).toEqual({ changed: ['Week 4: Now Easy week', 'Week 5: A new note.', 'Week 6: No name now.'] });
  });
});
