import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { id: 1 }, user: { id: 2 } }) }));
vi.mock('../../lib/native', () => ({ askForHealthAccess: vi.fn(), healthAccess: vi.fn() }));

import { chooseHealthPerson, readHealthSaving } from '../../lib/healthSaving';
import { askForHealthAccess } from '../../lib/native';
import HealthSection, { healthValue } from './HealthSection';

const NATE = { id: 7, name: 'Nate' };
const SAM = { id: 8, name: 'Sam' };
const onAccess = vi.fn();
const chosen = () => readHealthSaving('1:2').personId;
const tap = (name) => act(async () => fireEvent.click(screen.getByRole('switch', { name })));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  askForHealthAccess.mockResolvedValue('allowed');
});

it('asks Apple when turned on, and one person takes over from the other', async () => {
  render(<HealthSection people={[NATE, SAM]} access="allowed" onAccess={onAccess} />);
  await tap("Save Nate's workouts to Apple Health");
  expect(askForHealthAccess).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(7);
  await tap("Save Sam's workouts to Apple Health");
  expect(chosen()).toBe(8);
  expect(screen.getByRole('switch', { name: "Save Nate's workouts to Apple Health" })).not.toBeChecked();
  await tap("Save Sam's workouts to Apple Health");
  expect(chosen()).toBeNull();
});

it('stays off when Apple Health says no, and says where to change it', async () => {
  askForHealthAccess.mockResolvedValue('refused');
  const { rerender } = render(<HealthSection people={[NATE]} access="ask" onAccess={onAccess} />);
  await tap('Save workouts to Apple Health');
  expect(chosen()).toBeNull();
  expect(onAccess).toHaveBeenCalledWith('refused');
  rerender(<HealthSection people={[NATE]} access="refused" onAccess={onAccess} />);
  expect(screen.getByRole('status')).toHaveTextContent('open the Health app');
});

it('shows off once access is taken away in the Health app', () => {
  chooseHealthPerson('1:2', 7);
  render(<HealthSection people={[NATE]} access="refused" onAccess={onAccess} />);
  expect(screen.getByRole('switch')).not.toBeChecked();
});

it('says in the list whose workouts are saved', () => {
  expect(healthValue('ask', null, [NATE])).toBe('Off');
  expect(healthValue('allowed', 7, [NATE])).toBe('On');
  expect(healthValue('allowed', 8, [NATE, SAM])).toBe('Sam');
  expect(healthValue('refused', 7, [NATE])).toBe('Not allowed');
  expect(healthValue('allowed', 99, [NATE])).toBe('Off');
});
