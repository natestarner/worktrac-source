import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import RoutineDrawings from './RoutineDrawings';

const routine = {
  name: 'Mixed',
  exercises: [
    { exerciseId: 1, exerciseName: 'Burpees' },
    { exerciseId: 2, exerciseName: 'Barbell Back Squat' },
    { exerciseId: 3, exerciseName: 'Sled Push' },
    { exerciseId: 4, exerciseName: 'Barbell Bench Press' },
    { exerciseId: 5, exerciseName: 'Pull-Up' },
  ],
};

const exerciseById = new Map([
  [1, { id: 1, name: 'Burpees', imageKey: null }],
  [2, { id: 2, name: 'Barbell Back Squat', imageKey: 'barbell-back-squat' }],
  [3, { id: 3, name: 'Sled Push', imageKey: null }],
  [4, { id: 4, name: 'Barbell Bench Press', imageKey: 'barbell-bench-press' }],
  [5, { id: 5, name: 'Pull-Up', imageKey: 'pull-up' }],
]);

function drawings() {
  return [...screen.getByTestId('routine-drawings').querySelectorAll('.routine-drawing')].map((el) => el.dataset.drawing);
}

describe('RoutineDrawings', () => {
  // The shared page's cover shows three: an initials tile beside two drawings read as broken (Duet
  // loop 4 round 2), so exercises with a picture come first and initials only fill in.
  it('a short strip prefers exercises with a picture', () => {
    render(<RoutineDrawings routine={routine} exerciseById={exerciseById} limit={3} />);
    expect(drawings()).toEqual(['image', 'image', 'image']);
  });

  it('initials fill in when fewer exercises than the strip holds have one', () => {
    const fewer = new Map(exerciseById);
    fewer.set(5, { id: 5, name: 'Pull-Up', imageKey: null });
    render(<RoutineDrawings routine={routine} exerciseById={fewer} limit={3} />);
    expect(drawings()).toEqual(['initials', 'image', 'image']);
    expect(screen.getByTestId('routine-drawings')).toHaveTextContent('B');
  });

  it('a simple icon counts as a picture; chosen initials are drawn as initials', () => {
    const icons = new Map(exerciseById);
    icons.set(1, { id: 1, name: 'Burpees', imageKey: 'icon-cardio' });
    icons.set(3, { id: 3, name: 'Sled Push', imageKey: 'icon-initials' });
    render(<RoutineDrawings routine={routine} exerciseById={icons} />);
    expect(drawings()).toEqual(['icon', 'image', 'initials', 'image', 'image']);
    expect(screen.getByTestId('routine-drawings')).toHaveTextContent('SP');
  });

  it('with no limit, every exercise is drawn in the routine\u2019s order', () => {
    render(<RoutineDrawings routine={routine} exerciseById={exerciseById} />);
    expect(drawings()).toEqual(['initials', 'image', 'initials', 'image', 'image']);
  });
});
