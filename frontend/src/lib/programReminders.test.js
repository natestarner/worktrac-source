import { beforeEach, expect, it, vi } from 'vitest';
import { onRemindersChange, readReminders, setReminder } from './programReminders';

beforeEach(() => localStorage.clear());

it('is off for everyone, and each sign-in keeps its own', () => {
  expect(readReminders('1:1')).toEqual({});
  const heard = vi.fn();
  const stop = onRemindersChange(heard);
  setReminder('1:1', [7, 8], '06:45');
  setReminder('1:1', [8], null);
  stop();
  expect(heard).toHaveBeenCalledTimes(2);
  expect(readReminders('1:1')).toEqual({ 7: '06:45' });
  expect(readReminders('1:1')).toBe(readReminders('1:1'));
  expect(readReminders('1:2')).toEqual({});
});

it('reads something it cannot use as off', () => {
  localStorage.setItem('worktrac-program-reminders:1:1', '{"7":"25:99","8":"07:00"}');
  expect(readReminders('1:1')).toEqual({ 8: '07:00' });
  localStorage.setItem('worktrac-program-reminders:1:1', 'nonsense');
  expect(readReminders('1:1')).toEqual({});
});
