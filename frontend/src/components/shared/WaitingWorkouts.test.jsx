import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import WaitingWorkouts from './WaitingWorkouts';

vi.mock('../../hooks/useCatalogById', () => ({ useCatalogById: () => new Map() }));

// 2.7's end user test, SAV-F8: "4 sets" for the workout the end card had just called 3.
it('leaves warm-ups out of the number of sets, as the end card does', () => {
  const set = (id, warmup) => ({ id, weight: 50, reps: 5, unit: 'lb', ...(warmup ? { warmup } : {}) });
  const entries = [{ exerciseId: 1, exerciseName: 'Squat', sets: [set(1, true), set(2), set(3), set(4)] }];
  render(<WaitingWorkouts workouts={[{ id: 'a', startedAt: '2026-12-31T18:00:00Z', entries }]} />);
  expect(screen.getByText(/ · 3 sets$/)).toBeInTheDocument();
});
