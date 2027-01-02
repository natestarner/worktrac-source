import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/queryWrapper';
import { ProgramUpdateSheet } from './ProgramUpdate';

vi.mock('../routines/UpdateSheet', () => ({ UpdateSheet: ({ kept }) => <p>{kept}</p>, UpdateLine: () => null }));
vi.mock('../routines/useDoingIt', () => ({ useDoingIt: () => () => null }));

// It promised "you carry on from where you are", and passed over a whole week (Duet, 2027-01-01, R12).
it('warns somebody who went to a week that their place can change, and nobody else', () => {
  const sheet = (entries) => <ProgramUpdateSheet program={{ id: 3, name: 'Strong', workouts: [], mine: { entries } }} personId={7} onClose={vi.fn()} />;
  const { unmount } = renderWithQuery(sheet([{ kind: 'GO_TO', week: 2 }]));
  expect(screen.getByText(/pick the right week with “Go to another week”/)).toBeInTheDocument();
  unmount();
  renderWithQuery(sheet([{ kind: 'DONE', workoutId: 1 }]));
  expect(screen.queryByText(/Go to another week/)).toBeNull();
});
