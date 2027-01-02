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

  const lastSaved = () => setHouseholdPlates.mock.calls.at(-1);

  it('starts as a full gym set, and saves each change by itself', async () => {
    render(<HouseholdPlates />);
    expect(screen.getByText('45, 35, 25, 10, 5 and 2.5 lb plates, as many as it takes.')).toBeInTheDocument();

    press('What we own');
    press('One pair more of 45 lb');
    press('One pair fewer of 35 lb');
    expect(screen.getByRole('button', { name: 'One pair fewer of 35 lb' })).toBeDisabled();
    await waitFor(() => expect(auth.current.refreshPeople).toHaveBeenCalled());
    // Taps while the first was on its way went together after it.
    expect(setHouseholdPlates).toHaveBeenCalledTimes(2);
    expect(lastSaved()).toEqual(['lb', { 55: 0, 45: 2, 35: 0, 25: 1, 10: 1, 5: 2, 2.5: 1 }]);
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
  });

  it('shows what they own, and goes back to a full gym set and to their own again', async () => {
    auth.current.account = { defaultUnit: 'kg', plates: { kg: { 25: 0, 20: 3, 15: 0, 10: 1, 5: 0, 2.5: 0, 1.25: 0 } } };
    render(<HouseholdPlates />);
    expect(screen.getByText('3 pairs')).toBeInTheDocument();
    press('Full gym set');
    press('What we own');
    expect(screen.getByText('3 pairs')).toBeInTheDocument();
    press('Full gym set');
    await waitFor(() => expect(auth.current.refreshPeople).toHaveBeenCalled());
    expect(lastSaved()).toEqual(['kg', null]);
  });

  it('keeps change plates closed and off, and adds them to a full gym set', async () => {
    render(<HouseholdPlates />);
    expect(screen.queryByText('0.25 lb')).toBeNull();
    press(/^Small plates, under 2.5 lb.*None/);
    press('One pair more of 0.5 lb');
    press('One pair more of 1.25 lb');
    await waitFor(() => expect(auth.current.refreshPeople).toHaveBeenCalled());
    expect(lastSaved()).toEqual(['lb', { 1.25: 1, 0.5: 1 }]);
  });

  it('keeps their change plates when they go back to a full gym set, and can take the last one off', async () => {
    auth.current.account = { defaultUnit: 'kg', plates: { kg: { 20: 3, 0.5: 1 } } };
    // The account answers with what was saved, as it does in the app, before the next tap.
    auth.current.refreshPeople.mockImplementation(async () => {
      auth.current.account = { defaultUnit: 'kg', plates: { kg: lastSaved()[1] } };
    });
    render(<HouseholdPlates />);
    press('Full gym set');
    await waitFor(() => expect(auth.current.refreshPeople).toHaveBeenCalled());
    expect(lastSaved()).toEqual(['kg', { 0.5: 1 }]);
    press(/^Small plates.*1 size/);
    press('One pair fewer of 0.5 kg');
    await waitFor(() => expect(lastSaved()).toEqual(['kg', null]));
  });

  it('says so when the save fails, and shows what is saved', async () => {
    setHouseholdPlates.mockRejectedValue(new Error('nope'));
    render(<HouseholdPlates />);
    press('What we own');
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Full gym set' })).toHaveAttribute('aria-pressed', 'true'));
    cleanup();
  });

  it('can only be read with no signal', () => {
    act(() => onlineManager.setOnline(false));
    render(<HouseholdPlates />);
    expect(screen.getByRole('button', { name: 'What we own' })).toBeDisabled();
  });
});
