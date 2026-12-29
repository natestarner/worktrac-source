import { describe, expect, it } from 'vitest';
import { OPEN_EXERCISE_MS, workingOutNow } from './workingOutNow';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const at = (exerciseId, minutesAgo) => ({ exerciseId, leftScreenAt: NOW - minutesAgo * MIN });
const [MAYA, CHRIS, ELI, SAM] = [1, 2, 3, 4];
const rows = (open, more = {}) =>
  workingOutNow({ people: [MAYA, CHRIS, ELI, SAM], personId: CHRIS, open, isWorkingOut: () => true, now: NOW, ...more });

describe('workingOutNow', () => {
  it('lists what the others have open, the newest first, and never the person on screen', () => {
    expect(rows({ [MAYA]: at(10, 5), [CHRIS]: at(12, 1), [ELI]: at(11, 2) })).toEqual([
      { exerciseId: 11, personIds: [ELI] },
      { exerciseId: 10, personIds: [MAYA] },
    ]);
  });

  it('gives everybody on the same exercise one row', () => {
    expect(rows({ [MAYA]: at(10, 5), [ELI]: at(10, 2), [SAM]: at(11, 3) })).toEqual([
      { exerciseId: 10, personIds: [ELI, MAYA] },
      { exerciseId: 11, personIds: [SAM] },
    ]);
  });

  it('leaves out somebody whose workout is over', () => {
    expect(rows({ [MAYA]: at(10, 5), [ELI]: at(11, 2) }, { isWorkingOut: (id) => id === MAYA })).toEqual([{ exerciseId: 10, personIds: [MAYA] }]);
  });

  it('forgets somebody an hour after they were last on screen', () => {
    expect(rows({ [MAYA]: at(10, 59) })).toHaveLength(1);
    expect(rows({ [MAYA]: { exerciseId: 10, leftScreenAt: NOW - OPEN_EXERCISE_MS } })).toEqual([]);
  });

  it('leaves out an exercise the person on screen has done in this workout', () => {
    expect(rows({ [MAYA]: at(10, 5), [ELI]: at(11, 2) }, { logged: [10] })).toEqual([{ exerciseId: 11, personIds: [ELI] }]);
  });

  it('knows an exercise made offline by either of its ids', () => {
    const idOf = (id) => (id === 'temp-exercise-a' ? 10 : id);
    expect(rows({ [MAYA]: at('temp-exercise-a', 5), [ELI]: at(10, 2) }, { idOf })).toEqual([{ exerciseId: 10, personIds: [ELI, MAYA] }]);
    expect(rows({ [MAYA]: at(10, 5) }, { idOf, logged: ['temp-exercise-a'] })).toEqual([]);
  });
});
