import { describe, expect, it } from 'vitest';
import { NEW_ROUTINE_PATH, addExercisesPath, builderPath, builderRouteFromPath, editRoutinePath } from './routineRoutes';

describe('routineRoutes', () => {
  it('names the builder for a new routine and for an edit', () => {
    expect(builderPath(null)).toBe('/app/routines/new');
    expect(builderPath(12)).toBe('/app/routines/12/edit');
    expect(editRoutinePath(12)).toBe(builderPath(12));
    expect(addExercisesPath(NEW_ROUTINE_PATH)).toBe('/app/routines/new/add');
  });

  it('reads each builder path back', () => {
    expect(builderRouteFromPath('/app/routines/new')).toEqual({ routineId: null, adding: false });
    expect(builderRouteFromPath('/app/routines/new/add')).toEqual({ routineId: null, adding: true });
    expect(builderRouteFromPath('/app/routines/12/edit')).toEqual({ routineId: 12, adding: false });
    expect(builderRouteFromPath('/app/routines/12/edit/add')).toEqual({ routineId: 12, adding: true });
  });

  it('names nothing for any other path, and never throws', () => {
    for (const path of ['/app/routines', '/app/routines/', '/app/routines/abc/edit', '/app/routines/12', '/app/log', '/app/routines/%E0/edit', null, undefined, 42]) {
      expect(builderRouteFromPath(path)).toBeNull();
    }
  });
});
