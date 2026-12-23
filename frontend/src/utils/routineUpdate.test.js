import { describe, expect, it } from 'vitest';
import { updateGroups } from './routineUpdate';

const step = (kind, exerciseName, details = [], position = 1) => ({ kind, exerciseName, details, position, imageKey: null });
const detail = (field, from, to) => ({ field, from, to });
const said = (update) => updateGroups(update).map((g) => [g.label, ...g.rows.map((r) => [r.name, ...r.details])]);

describe('updateGroups', () => {
  it('groups what changed, the routine itself first under Changed', () => {
    expect(
      said({
        routine: [detail('rounds', '3', '4'), detail('roundRest', null, 'until_ready'), detail('type', 'standard', 'timed')],
        steps: [
          step('added', 'Plank', [detail('time', null, '45'), detail('rest', null, '15'), detail('note', null, 'Hips level')]),
          step('changed', 'Squat', [detail('time', '40', '45'), detail('rest', '30', null), detail('position', '3', '1')]),
          step('moved', 'Lunge', [], 4),
          step('removed', 'Burpee', [], null),
        ],
      }),
    ).toEqual([
      ['Added', ['Plank', '0:45 · Rest 0:15', 'Note: Hips level']],
      [
        'Changed',
        ['Rounds', '3 → 4'],
        ['Rest between rounds', 'none → until ready'],
        ['How it plays', 'Self-paced → Timed'],
        ['Squat', '0:40 → 0:45 · Rest 0:30 → none · Now step 1'],
      ],
      ['Moved', ['Lunge', 'Now step 4']],
      ['Removed', ['Burpee']],
    ]);
  });

  it('words the rest, and leaves out a field it does not know', () => {
    expect(
      said({
        routine: [detail('name', 'Legs', 'Leg Day'), detail('colour', 'red', 'blue')],
        steps: [
          step('changed', 'Squat', [detail('time', '40', 'until_done'), detail('section', 'main', 'warmup'), detail('note', 'x', null), detail('tempo', '1', '2')]),
        ],
      }),
    ).toEqual([['Changed', ['Name', 'Legs → Leg Day'], ['Squat', '0:40 → Until done · In the warm-up', 'Note removed']]]);
    expect(updateGroups(null)).toEqual([]);
  });
});
