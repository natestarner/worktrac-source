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

  it('says a new cover photo, which has nothing before or after', () => {
    expect(said({ routine: [detail('cover', null, null)], steps: [] })).toEqual([['Changed', ['Cover photo', 'A new one.']]]);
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

  it('says a step’s sets and reps as its Target does', () => {
    const lines = (from, to) => said({ steps: [step('changed', 'Squat', [detail('targets', from, to)])] })[0][1][1];
    expect(lines('3x8', '4x6-8')).toBe('3 sets · 8 reps → 4 sets · 6–8 reps');
    expect(lines(null, '3x12,10,8')).toBe('3 sets · 12, 10, 8 reps');
    expect(lines('x10', '3x')).toBe('10 reps → 3 sets');
    expect(lines('3x', null)).toBe('No sets or reps now');
  });
});

describe('updateGroups: circuits', () => {
  const circuit = (exercises, firstExercise, rounds, more = {}, was = null) => ({
    was,
    exercises,
    firstExercise,
    circuit: { id: null, name: null, rounds, oneAtATime: false, roundRestSeconds: null, roundRestUntilReady: false, restAfterSeconds: null, restAfterUntilReady: false, ...more },
  });
  const words = (circuitsNow, circuitsThen, steps = [], timed = true, routine = []) => updateGroups({ circuitsNow, circuitsThen, steps, routine }, timed).map((g) => [g.label, ...g.rows.map((r) => [r.name, ...r.details])]);

  // An exercise's own, which updates bring since how-to videos (Nate, 2026-12-28).
  it('says what changed about the exercise itself, a line each', () => {
    const details = [
      detail('note', null, 'Chest up'),
      detail('video', null, 'Jess Moreno'),
      detail('picture', 'air-squat', null),
      detail('muscles', 'quads/', 'glutes/'),
      detail('loadType', 'external', 'bodyweight'),
      detail('alternativeExercise', 'Leg Press', 'video'),
      detail('alternativeExercise', 'Hack Squat', 'somethingNewer'),
    ];
    expect(words([], [], [step('changed', 'Squat', details)])).toEqual([
      [
        'Changed',
        [
          'Squat',
          'Note: Chest up',
          'New how-to video',
          'Picture removed',
          'Muscles worked changed',
          'How its weight is entered changed',
          'Leg Press: new how-to video',
        ],
      ],
    ]);
    expect(words([], [], [step('changed', 'Squat', [detail('video', 'Jess Moreno', null)])])).toEqual([['Changed', ['Squat', 'How-to video removed']]]);
  });

  it('says what a new circuit is, and only what changed on one that was there', () => {
    expect(
      words(
        [circuit(3, 'Squat', 3, { roundRestSeconds: 60 })],
        [circuit(3, 'Squat', 4, { name: 'Strength', roundRestSeconds: 60, restAfterSeconds: 90 }, 0), circuit(2, 'Burpee', 2, { roundRestUntilReady: true })],
      ),
    ).toEqual([
      ['Added', ['Circuit 2', '2 rounds · Rest between rounds until ready']],
      ['Changed', ['Strength', 'Circuit → Strength', '3 rounds → 4 rounds · Rest after it none → 1:30']],
    ]);
  });

  it('says a circuit is gone, and nothing about one that is as it was', () => {
    const kept = [2, 'Squat', 3];
    expect(words([circuit(...kept), circuit(2, 'Burpee', 2)], [circuit(...kept, {}, 0)])).toEqual([['Removed', ['Circuit 2']]]);
  });

  it('says the order by its sets', () => {
    expect(words([circuit(2, 'Squat', 3)], [circuit(2, 'Squat', 3, { oneAtATime: true, roundRestSeconds: 45 }, 0)])).toEqual([
      ['Changed', ['Circuit', '3 rounds → 3 sets of each · Rest between sets none → 0:45']],
    ]);
  });

  it('says which circuit an exercise is in now', () => {
    const now = [circuit(2, 'Squat', 3), circuit(2, 'Burpee', 3)];
    const then = [circuit(1, 'Squat', 3, {}, 0), circuit(3, 'Lunge', 3, { name: 'Finisher' }, 1)];
    const [group] = words(now, then, [step('changed', 'Lunge', [detail('circuit', '0', '1')]), step('changed', 'Squat', [detail('circuit', '1', '0')])]).filter(([label]) => label === 'Changed');
    expect(group).toContainEqual(['Lunge', 'In Finisher']);
    expect(group).toContainEqual(['Squat', 'On its own now']);
  });

  it('calls a self-paced one a superset, and has no rests to say', () => {
    const plain = circuit(4, 'Squat', 1);
    const split = [circuit(2, 'Squat', 3, { roundRestSeconds: 60 }), circuit(2, 'Lunge', 1, {}, 0)];
    expect(words([plain], split, [], false)).toEqual([['Added', ['Superset', '3 rounds']]]);
    expect(words(split.map((c) => ({ ...c, was: null })), [{ ...plain, was: 0 }], [step('changed', 'Lunge', [detail('circuit', '0', '0')])], false)).toEqual([
      ['Changed', ['Lunge', 'Not in Superset now']],
      ['Removed', ['Superset', 'Its exercises stay, on their own.']],
    ]);
  });
});
