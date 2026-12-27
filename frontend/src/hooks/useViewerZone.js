import { useSyncExternalStore } from 'react';
import { deviceTimeZone } from '../utils/datetime';

// The zone every day, week and streak on this device is worked out in: the viewer's own, where they are now.
// It is read again when the app comes back to the front, so after a flight Trends, records and the widgets
// count days as History's headings already do, without Huddle being reopened.
export function useViewerZone() {
  return useSyncExternalStore(onReturn, deviceTimeZone);
}

function onReturn(check) {
  document.addEventListener('visibilitychange', check);
  return () => document.removeEventListener('visibilitychange', check);
}
