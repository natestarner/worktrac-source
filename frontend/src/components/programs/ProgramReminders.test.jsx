import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { setReminder } from '../../lib/programReminders';
import ProgramReminders from './ProgramReminders';
import RemindMe from './RemindMe';

const native = vi.hoisted(() => ({
  hasReminders: vi.fn(() => true),
  scheduleProgramReminders: vi.fn(),
  listenForReminderTaps: vi.fn(() => () => {}),
  askForReminders: vi.fn(),
  remindersAllowed: vi.fn(async () => true),
}));
vi.mock('../../lib/native', () => native);
const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
const PEOPLE = [{ id: 7, name: 'Nora' }, { id: 8, name: 'Sam' }];
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: PEOPLE, account: { id: 1 }, user: { id: 1 } }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => true }) }));
const selectPerson = vi.fn();
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ selectPerson }) }));
let lists;
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: (id) => lists[id] }));

const program = {
  id: 3, name: 'Strong at Home', timesAround: 4,
  workouts: [{ id: 11, week: 1, name: 'Legs' }],
  mine: { trainingDays: 127, startedAt: '2026-12-01T10:00:00Z', entries: [] },
};
const last = () => native.scheduleProgramReminders.mock.lastCall?.[0];

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  native.hasReminders.mockReturnValue(true);
  lists = { 7: { active: program, loading: false, unavailable: false }, 8: { active: null, loading: true, unavailable: false } };
});

it('does nothing on the web', () => {
  native.hasReminders.mockReturnValue(false);
  setReminder('1:1', [7], '07:00');
  render(<ProgramReminders />);
  expect(native.scheduleProgramReminders).not.toHaveBeenCalled();
});

it('sets them for whoever turned them on, and takes them back when nobody has', () => {
  render(<ProgramReminders />);
  expect(last()).toEqual([]);
  act(() => setReminder('1:1', [7], '07:00'));
  expect(last()).toHaveLength(12);
  expect(last()[0]).toMatchObject({ personId: 7, title: 'Today: Legs' });
  act(() => setReminder('1:1', [7], null));
  expect(last()).toEqual([]);
});

it('leaves what the phone has alone until every program is known', () => {
  setReminder('1:1', [7, 8], '07:00');
  render(<ProgramReminders />);
  expect(native.scheduleProgramReminders).not.toHaveBeenCalled();
});

it('opens the Log of the person it was for', () => {
  render(<ProgramReminders />);
  act(() => native.listenForReminderTaps.mock.calls[0][0](8));
  expect(selectPerson).toHaveBeenCalledWith(8);
  expect(navigate).toHaveBeenCalledWith('/app/log');
});

it('asks iOS when turned on, and stays off with a reason when it says no', async () => {
  const onChange = vi.fn();
  render(<RemindMe time={null} onChange={onChange} />);
  native.askForReminders.mockResolvedValueOnce(false);
  fireEvent.click(screen.getByRole('switch', { name: 'Remind me' }));
  expect(await screen.findByText(/Notifications are off for Huddle/)).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  native.askForReminders.mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole('switch', { name: 'Remind me' }));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith('07:00'));
});

it('shows off when iOS stopped allowing them, though a time is kept', async () => {
  native.remindersAllowed.mockResolvedValueOnce(false);
  render(<RemindMe time="06:30" onChange={() => {}} />);
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Remind me' })).not.toBeChecked());
  expect(screen.queryByLabelText('Reminder time')).toBeNull();
});
