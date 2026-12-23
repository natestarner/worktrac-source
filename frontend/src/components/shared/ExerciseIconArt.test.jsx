import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ExerciseThumb from './ExerciseThumb';
import { EXERCISE_ICONS } from '../../utils/exerciseIcons';

describe('ExerciseThumb with a simple icon', () => {
  it.each(EXERCISE_ICONS.map((i) => [i.key]))('draws %s itself, with no file to load', (imageKey) => {
    const { container } = render(<ExerciseThumb exercise={{ name: 'Sled Push', imageKey }} large />);
    expect(container.querySelector('.exercise-thumb')).toHaveAttribute('data-thumb', 'icon');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg').childElementCount).toBeGreaterThan(0);
  });

  it('draws initials from the exercise\u2019s own name', () => {
    const { container } = render(<ExerciseThumb exercise={{ name: 'Sled Push', imageKey: 'icon-initials' }} />);
    expect(container).toHaveTextContent('SP');
  });

  it('still shows the dumbbell when nothing was chosen', () => {
    const { container } = render(<ExerciseThumb exercise={{ name: 'Sled Push', imageKey: null }} />);
    expect(container.querySelector('.exercise-thumb')).toHaveAttribute('data-thumb', 'placeholder');
  });
});
