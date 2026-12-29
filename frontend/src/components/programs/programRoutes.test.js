import { expect, it } from 'vitest';
import { addWorkoutsPath, programBuilderFromPath, programBuilderPath, programPath } from './programRoutes';

it('reads back the builder paths it makes, and nothing else', () => {
  expect(programBuilderFromPath(programBuilderPath(null))).toEqual({ programId: null, adding: false });
  expect(programBuilderFromPath(addWorkoutsPath(null))).toEqual({ programId: null, adding: true });
  expect(programBuilderFromPath(programBuilderPath(7))).toEqual({ programId: 7, adding: false });
  expect(programBuilderFromPath(addWorkoutsPath(7))).toEqual({ programId: 7, adding: true });
  for (const other of [programPath(7), '/app/routines/new', '/app/routines/program/x/edit', '/app/routines/program/%/edit', undefined]) {
    expect(programBuilderFromPath(other)).toBeNull();
  }
});
