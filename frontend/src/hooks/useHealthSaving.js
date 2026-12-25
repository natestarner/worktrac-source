import { useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';
import { healthLogin, onHealthSavingChange, readHealthSaving } from '../lib/healthSaving';

/** Whose workouts this device saves to Apple Health (lib/healthSaving.js), for this sign-in. */
export function useHealthSaving() {
  const { account, user } = useAuth();
  const login = healthLogin(account, user);
  return { login, saving: useSyncExternalStore(onHealthSavingChange, () => readHealthSaving(login)) };
}
