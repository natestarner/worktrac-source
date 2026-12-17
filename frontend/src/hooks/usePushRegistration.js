import { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { syncPushRegistration } from '../lib/native';

// Mounted once, in AppShell (phase 6). Tells the server this device's push address for the signed-in
// login, at launch, after a sign-in or household switch, and whenever the app comes back to the
// front (iOS can hand an app a new address at any time). It never ASKS iOS: that happens the first
// time it is about something, starting or joining a family routine (TimedPlayContext, FollowPage).
// A no-op on the web, where the invitation comes by email (lib/native/push.js).
//
// Not a connectivity branch: a registration that fails is tried again at the next of these, and an
// invitation sent meanwhile goes by email.
export function usePushRegistration() {
  const { user, account } = useAuth();
  const loginKey = `${account?.id ?? ''}:${user?.id ?? ''}`;
  useEffect(() => {
    if (loginKey === ':') return undefined;
    syncPushRegistration();
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncPushRegistration();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loginKey]);
}
