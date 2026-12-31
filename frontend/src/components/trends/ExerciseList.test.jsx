import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import ExerciseList from './ExerciseList';

it('is not there at all while no exercise has a number', () => {
  const { container } = render(<ExerciseList exercises={[]} period="last 12 weeks" count={5} catalogById={new Map()} styles={new Map()} unit="lb" onOpen={() => {}} />);
  expect(screen.queryByText(/Your exercises/)).not.toBeInTheDocument();
  expect(container).toBeEmptyDOMElement();
});
