import { useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';
import { onRemindersChange, readReminders } from '../lib/programReminders';

/** When this device reminds each person on their training days (lib/programReminders.js), for this sign-in. */
export function useProgramReminders() {
  const { account, user } = useAuth();
  const login = `${account?.id}:${user?.id}`;
  return { login, reminders: useSyncExternalStore(onRemindersChange, () => readReminders(login)) };
}
