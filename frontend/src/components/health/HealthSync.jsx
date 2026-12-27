import { useEffect, useRef } from 'react';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useAuth } from '../../context/AuthContext';
import { useHealthSaving } from '../../hooks/useHealthSaving';
import { useHistory } from '../../hooks/useHistory';
import { noteInHealth, readHealthSaving, workoutsForHealth } from '../../lib/healthSaving';
import { saveToHealth } from '../../lib/native';

// Saves finished workouts to Apple Health while Huddle is on screen (lib/healthSaving.js says which).
// Mounted once, in AppShell. Off until someone turns it on in App settings, which only the iPhone app
// offers, so on the web it reads nothing. Not a connectivity branch: Health is on the phone, and a workout
// logged with no signal is saved once History has it.
const TRY_AGAIN_MS = 30_000;

export default function HealthSync() {
  const { login, saving } = useHealthSaving();
  const { people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { personId } = saving;
  if (personId == null || !(people ?? []).some((p) => p.id === personId) || !canWritePerson(personId)) return null;
  return <Saver key={`${login}:${personId}`} login={login} personId={personId} />;
}

function Saver({ login, personId }) {
  const { history } = useHistory(personId);
  const latest = useRef(history);
  latest.current = history;
  const save = useRef(null);

  useEffect(() => {
    let stopped = false;
    let running = false;
    let again = false;
    let timer = null;

    // One pass at a time: History can change while iOS is still answering.
    save.current = async () => {
      if (running) again = true;
      if (running || stopped || document.visibilityState !== 'visible') return;
      running = true;
      again = false;
      clearTimeout(timer);
      let waiting = false;
      for (const workout of workoutsForHealth(readHealthSaving(login), latest.current)) {
        const result = await saveToHealth({ id: `huddle-workout-${workout.sessionId}`, from: workout.from, to: workout.to });
        if (result === 'later') waiting = true;
        else noteInHealth(login, workout, result);
        if (stopped) return;
      }
      running = false;
      if (again) save.current();
      // The Watch may still be finishing its own, or the phone was just locked.
      else if (waiting) timer = setTimeout(save.current, TRY_AGAIN_MS);
    };

    const onVisible = () => save.current();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [login]);

  useEffect(() => void save.current(), [history]);

  return null;
}
