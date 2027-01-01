import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useOpenProgramBuilder } from '../programs/useOpenProgramBuilder';
import { useOpenBuilder } from './useOpenBuilder';

const navigate = vi.fn();
const showToast = vi.fn();
let doing = null;
vi.mock('react-router-dom', async (original) => ({ ...(await original()), useNavigate: () => navigate }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ routineDraft: null, programDraft: null }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast, openConfirm: vi.fn() }) }));
vi.mock('./useDoingIt', () => ({ useDoingIt: () => (ids, todo) => (doing != null && ids.includes(doing) ? `Ana is doing it, can't ${todo}` : null) }));

beforeEach(() => {
  vi.clearAllMocks();
  doing = null;
});

// Nate, 2026-12-31: nothing is edited while somebody is doing it. Said on Edit, before the work and not at Save.
describe('Edit while somebody is doing it', () => {
  it('a routine: says who, and opens nothing', () => {
    const { openBuilder } = renderHook(() => useOpenBuilder([])).result.current;
    doing = 5;
    openBuilder(5);
    expect(showToast).toHaveBeenCalledWith("Ana is doing it, can't change it");
    expect(navigate).not.toHaveBeenCalled();
    openBuilder(6);
    openBuilder(null);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  // The server takes those at any time (2.7's review, 2027-01-01).
  it('not their own targets, nor one changed in a program’s draft', () => {
    const { openBuilder } = renderHook(() => useOpenBuilder([{ id: 5, editable: false }, { id: 6, editable: true }])).result.current;
    doing = 5;
    openBuilder(5);
    doing = 6;
    openBuilder(6, { state: { fromProgram: { forProgram: true } } });
    expect(showToast).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it('a program with that routine in it: the same', () => {
    const programs = [{ id: 1, workouts: [{ routineId: 4 }, { routineId: 5 }] }, { id: 2, workouts: [{ routineId: 4 }] }];
    const { openProgramBuilder } = renderHook(() => useOpenProgramBuilder(programs)).result.current;
    doing = 5;
    openProgramBuilder(1);
    expect(showToast).toHaveBeenCalledWith("Ana is doing it, can't change the program");
    expect(navigate).not.toHaveBeenCalled();
    openProgramBuilder(2);
    openProgramBuilder(null);
    expect(navigate).toHaveBeenCalledTimes(2);
  });
});
