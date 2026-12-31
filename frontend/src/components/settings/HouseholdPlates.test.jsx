import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HouseholdPlates from './HouseholdPlates';
import { setHouseholdPlates } from '../../api/account';

vi.mock('../../api/account', () => ({ setHouseholdPlates: vi.fn() }));
const auth = vi.hoisted(() => ({ current: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth.current }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));

const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('HouseholdPlates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.current = { account: { defaultUnit: 'lb' }, refreshPeople: vi.fn().mockResolvedValue() };
    setHouseholdPlates.mockResolvedValue({});
  });
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it('starts as a full gym set, and saves a list once', async () => {
    render(<HouseholdPlates />);
    expect(screen.getByText('45, 35, 25, 10, 5 and 2.5 lb plates, as many as it takes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save plates' })).toBeNull();

    press('What we own');
    press('One pair more of 45 lb');
    press('One pair fewer of 35 lb');
    expect(screen.getByRole('button', { name: 'One pair fewer of 35 lb' })).toBeDisabled();
    press('Save plates');
    await waitFor(() => expect(auth.current.refreshPeople).toHaveBeenCalled());
    expect(setHouseholdPlates.mock.calls).toEqual([['lb', { 55: 0, 45: 2, 35: 0, 25: 1, 10: 1, 5: 2, 2.5: 1 }]]);
  });

  it('shows what they own, and goes back to a full gym set', async () => {
    auth.current.account = { defaultUnit: 'kg', plates: { kg: { 25: 0, 20: 3, 15: 0, 10: 1, 5: 0, 2.5: 0, 1.25: 0 } } };
    render(<HouseholdPlates />);
    expect(screen.getByText('3 pairs')).toBeInTheDocument();
    press('Full gym set');
    press('Save plates');
    await waitFor(() => expect(setHouseholdPlates).toHaveBeenCalledWith('kg', null));
  });

  it('keeps change plates closed and off, and adds them to a full gym set', async () => {
    render(<HouseholdPlates />);
    expect(screen.queryByText('0.25 lb')).toBeNull();
    press(/^Small plates, under 2.5 lb.*None/);
    press('One pair more of 0.5 lb');
    press('One pair more of 1.25 lb');
    press('Save plates');
    await waitFor(() => expect(auth.current.refreshPeople).toHaveBeenCalled());
    expect(setHouseholdPlates.mock.calls).toEqual([['lb', { 1.25: 1, 0.5: 1 }]]);
  });

  it('keeps their change plates when they go back to a full gym set, and can take the last one off', async () => {
    auth.current.account = { defaultUnit: 'kg', plates: { kg: { 20: 3, 0.5: 1 } } };
    render(<HouseholdPlates />);
    press('Full gym set');
    press('Save plates');
    await waitFor(() => expect(setHouseholdPlates).toHaveBeenLastCalledWith('kg', { 0.5: 1 }));
    // Nothing can be pressed until the save has finished.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Full gym set' })).toBeEnabled());
    press('Full gym set');
    press(/^Small plates.*1 size/);
    press('One pair fewer of 0.5 kg');
    press('Save plates');
    await waitFor(() => expect(setHouseholdPlates).toHaveBeenLastCalledWith('kg', null));
  });

  it('keeps the change and says so when the save fails', async () => {
    setHouseholdPlates.mockRejectedValue(new Error('nope'));
    render(<HouseholdPlates />);
    press('What we own');
    press('Save plates');
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'What we own' })).toHaveAttribute('aria-pressed', 'true');
    cleanup();
  });

  it('can only be read with no signal', () => {
    act(() => onlineManager.setOnline(false));
    render(<HouseholdPlates />);
    expect(screen.getByRole('button', { name: 'What we own' })).toBeDisabled();
  });
});
