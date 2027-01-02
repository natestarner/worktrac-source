import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppState } from '../../context/AppStateContext';
import { draftFromRoutine, setDraftName } from './routineDraft';
import { useSaveAsRoutine } from './useSaveAsRoutine';

const navigate = vi.fn();
const showToast = vi.fn();
const openConfirm = vi.fn();
const setRoutineDraft = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
vi.mock('./useDoingIt', () => ({ useDoingIt: () => () => null }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast, openConfirm }) }));
vi.mock('../../hooks/useExercises', () => ({ useExercises: () => ({ exercises: [{ id: 1, name: 'Bench Press' }] }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: () => ({ routines: [], everyRoutine: [] }) }));

const entry = (exerciseId, exerciseName) => ({ exerciseId, exerciseName, sets: [{ weight: 100, reps: 8 }] });

function save(entries, routineDraft = null) {
  useAppState.mockReturnValue({ routineDraft, setRoutineDraft, clearRoutineDraft: vi.fn() });
  renderHook(() => useSaveAsRoutine(7)).result.current(entries);
}

describe('useSaveAsRoutine', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens the builder with the workout in it', () => {
    save([entry(1, 'Bench Press')]);

    expect(setRoutineDraft.mock.calls[0][0].rows.map((r) => r.exerciseId)).toEqual([1]);
    expect(navigate).toHaveBeenCalledWith('/app/routines/new');
    expect(showToast).not.toHaveBeenCalled();
  });

  it('asks before it replaces another routine with unsaved changes', () => {
    save([entry(1, 'Bench Press')], setDraftName(draftFromRoutine(null), 'Leg day'));

    expect(setRoutineDraft).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    const [message, onConfirm] = openConfirm.mock.calls[0];
    expect(message).toBe('Your unsaved changes to Leg day will be lost.');

    onConfirm();
    expect(setRoutineDraft).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/app/routines/new');
  });

  it('says what it left out, and opens nothing when that is all of it', () => {
    save([entry(1, 'Bench Press'), entry(9, 'Old Curl')]);
    expect(showToast).toHaveBeenCalledWith("Old Curl isn't in your library any more, so not in this routine.");
    expect(navigate).toHaveBeenCalledTimes(1);

    save([entry(9, 'Old Curl')]);
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
