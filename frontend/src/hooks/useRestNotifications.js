import { useCallback, useEffect, useRef } from 'react';
import { useUI } from '../context/UIContext';
import { useAuth } from '../context/AuthContext';
import {
  ensureRestNotificationPermission,
  noteRestAlerts,
  scheduleRestNotifications,
} from '../lib/native';

// iOS refuses an alert for a moment that has passed by the time it gets there.
const MIN_LEAD_MS = 250;

// Which rest timers should nudge the person, and when. A timer the person has turned off
// (restTimerEnabled false) never nudges, a capped one has nothing left to say, and one already full
// would fire the instant the app is backgrounded, which the ring on screen already said.
export function restNotificationsFor(restTimers, people, now) {
  const items = [];
  for (const [personId, timer] of Object.entries(restTimers ?? {})) {
    if (!timer || timer.capped) continue;
    const person = (people ?? []).find((p) => String(p.id) === String(personId));
    if (person && person.restTimerEnabled === false) continue;
    const dueAt = timer.startedAt + timer.targetSeconds * 1000;
    if (dueAt - now < MIN_LEAD_MS) continue;
    items.push({ personId, at: new Date(dueAt), since: timer.startedAt, name: person?.name ?? null });
  }
  return items;
}

// Mounted once, in AppShell. The device is asked to say "rest's up" at the moment the ring will have
// filled, as soon as a rest starts, and again whenever one changes or ends. Not when the phone locks: by
// then the page may have no time left (lib/native/notifications.js). With Huddle on screen the alert is
// dropped, because the ring says it. Inside the App Store app only -- on the web every lib/native call
// here is a no-op, so this hook changes nothing there.
//
// ⚠️ Always asked for, whatever the Apple Watch is doing: iOS sends it to a Watch that is worn, and to this
// phone when it isn't. Until 2026-12-26 a workout running on the Watch switched it off here, so a Watch
// lying on a table took "Rest's up" with it.
//
// Not a connectivity branch: notifications are local to the device and need no network at all.
export function useRestNotifications() {
  const { restTimers, celebration } = useUI();
  const { people } = useAuth();
  const latest = useRef({ restTimers, people });
  latest.current = { restTimers, people };
  const schedule = useCallback(
    () => scheduleRestNotifications(restNotificationsFor(latest.current.restTimers, latest.current.people, Date.now())),
    [],
  );

  // Ask at the first rest that STARTS with nothing celebrating on screen -- the moment the question
  // makes sense, never at launch, and never on top of a celebration. A person's very first set
  // always raises its "First Barbell Bench Press" card, and iOS's alert landed right over it
  // (TestFlight 1.4 build 34, 2026-11-25: "that is a special time for them"). A rest that began
  // under a card is passed over for good, so dismissing the card does not raise the alert either;
  // the next set's rest asks instead. iOS shows the alert once per install, so this decides only
  // WHEN; the adapter makes repeat calls cheap.
  const latestStart = Object.values(restTimers ?? {}).reduce(
    (latest, t) => (t && !t.capped && t.startedAt > latest ? t.startedAt : latest),
    0,
  );
  const consideredStart = useRef(0);
  useEffect(() => {
    if (!latestStart || consideredStart.current === latestStart) return;
    consideredStart.current = latestStart;
    if (celebration) return;
    // The first answer comes after this rest began, so it is asked for again then.
    Promise.resolve(ensureRestNotificationPermission()).then(schedule);
    // Keyed on the START, deliberately not on `celebration`: its closing must not re-ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestStart]);

  // Everything an alert says, and nothing that changes while it runs.
  const alerts = JSON.stringify(
    restNotificationsFor(restTimers, people, 0).map(({ personId, at, name }) => [personId, at, name]),
  );
  useEffect(() => void schedule(), [alerts, schedule]);
  useEffect(() => {
    const onVisibility = () => noteRestAlerts(document.visibilityState === 'hidden' ? 'Locked or left' : 'Opened');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  // Signed out: whoever holds the phone next isn't resting.
  useEffect(() => () => void scheduleRestNotifications([]), []);
}
