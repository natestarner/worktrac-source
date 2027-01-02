import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useProgramAfter } from './useProgramAfter';

let mockPrograms = [];
let mockRoutines = [];
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: () => ({ programs: mockPrograms }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: () => ({ everyRoutine: mockRoutines }) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [] }) }));

const STATS = { status: 'loading', history: [], live: null };
const WORKOUTS = [[11, 1, 'Legs'], [12, 1, 'Push'], [21, 2, 'Legs']].map(([id, week, name]) => ({ id, week, name, routineId: id }));
const done = (workoutId) => ({ key: `k${workoutId}`, kind: 'DONE', lap: 1, workoutId, happenedAt: '2026-12-01T10:00:00Z' });
const after = (workoutId, entries, exercise = 'Goblet Squat') => {
  mockPrograms = [{ id: 1, name: 'Strong Base', timesAround: 1, workouts: WORKOUTS, mine: { entries: entries.map(done) } }];
  mockRoutines = WORKOUTS.map((w) => ({ id: w.routineId, exercises: [{ exerciseId: 5, exerciseName: exercise }] }));
  const week = WORKOUTS.find((w) => w.id === workoutId).week;
  return renderHook(() => useProgramAfter(7, { key: 'now', routineName: 'x', program: { programId: 1, lap: 1, week, workoutId } }, STATS)).result.current;
};

// Nate, 2027-01-01: the ordinary card says "Week 1 done" and what's next.
describe('what a finished workout says about its program', () => {
  it('names the week only when this was the last of it', () => {
    expect(after(11, [])).toEqual({ programId: 1, name: 'Strong Base', done: 1, total: 3, finished: false });
    expect(after(12, [11])).toMatchObject({ done: 2, week: 1, next: 'Legs' });
    expect(after(11, [12])).toMatchObject({ done: 2, week: 1, next: 'Legs' });
  });

  it('has what it all came to once the program is over, and whether a barbell was in it', () => {
    expect(after(21, [11, 12])).toMatchObject({ finished: true, workouts: 3, weeks: 2, barbell: false, piles: [{ from: 1, to: 1 }, { from: 2, to: 2 }] });
    expect(after(21, [11, 12], 'Barbell Back Squat').barbell).toBe(true);
  });
});
