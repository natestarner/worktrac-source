import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminExercises from './AdminExercises';
import { getWantedExercises } from '../../api/admin';

vi.mock('../../api/admin', () => ({ getWantedExercises: vi.fn() }));

describe('AdminExercises', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('lists what people wanted in the order sent, with what to do about each', async () => {
    getWantedExercises.mockResolvedValue({
      minimumHouseholds: 3,
      hiddenNames: 12,
      exercises: [
        { name: 'Meadows Row', households: 10, fix: 'MISSING', libraryName: null },
        { name: 'Warm-up', households: 5, fix: 'IGNORE', libraryName: null },
        { name: 'Barbell Squat Back', households: 3, fix: 'OTHER_NAME', libraryName: 'Barbell Back Squat' },
      ],
    });
    render(<AdminExercises />);

    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      'Meadows RowNot in Huddle. Add the exercise.10',
      'Warm-upToo general to be one exercise. Ignore it.5',
      'Barbell Squat BackLooks like Barbell Back Squat. Add the name to search.3',
    ]);
    expect(screen.getByText(/12 more names were added by fewer than 3 households, so they stay hidden/)).toBeInTheDocument();
  });

  it('says why the page is empty', async () => {
    getWantedExercises.mockResolvedValue({ minimumHouseholds: 3, hiddenNames: 1, exercises: [] });
    render(<AdminExercises />);
    expect(await screen.findByText('No exercise has been added by 3 households yet.')).toBeInTheDocument();
    expect(screen.getByText(/1 more name was added by fewer than 3 households, so it stays hidden/)).toBeInTheDocument();
  });

  it('shows what went wrong', async () => {
    getWantedExercises.mockRejectedValue(new Error('No connection'));
    render(<AdminExercises />);
    expect(await screen.findByText('No connection')).toBeInTheDocument();
  });
});
