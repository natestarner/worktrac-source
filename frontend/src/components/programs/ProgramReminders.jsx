import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useProgramReminders } from '../../hooks/useProgramReminders';
import { usePrograms } from '../../hooks/usePrograms';
import { hasReminders, listenForReminderTaps, scheduleProgramReminders } from '../../lib/native';
import { planOf } from '../../utils/programPlan';
import { remindersFor } from '../../utils/reminders';

// Keeps the training days' reminders on this iPhone right (lib/native/notifications.js). Mounted once, in AppShell;
// on the web it renders nothing and reads nothing. Not a connectivity branch: the phone holds them, and what is next
// comes from the programs on this device, workouts still waiting to sync included.
export default function ProgramReminders() {
  return hasReminders() ? <Reminders /> : null;
}

function Reminders() {
  const { people } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { selectPerson } = useAppState();
  const { reminders } = useProgramReminders();
  const navigate = useNavigate();
  const [programs, setPrograms] = useState({}); // by person: the one they are doing, or null for none
  const report = useCallback((id, program) => setPrograms((held) => ({ ...held, [id]: program })), []);

  const everyone = people ?? [];
  const reminded = everyone.filter((p) => reminders[p.id] && canWritePerson(p.id));
  // Until everyone's program is known the phone keeps what it has: a list still loading is not "nothing to do".
  const ready = people != null && reminded.every((p) => programs[p.id] !== undefined);
  const latest = useRef();
  latest.current = () =>
    remindersFor(
      reminded
        .filter((p) => programs[p.id])
        .map((p) => ({
          personId: p.id,
          name: everyone.length > 1 ? p.name : null,
          time: reminders[p.id],
          program: programs[p.id],
          plan: planOf(programs[p.id]),
        })),
    );
  const sent = ready ? JSON.stringify(latest.current()) : null;
  useEffect(() => {
    if (sent) scheduleProgramReminders(JSON.parse(sent));
  }, [sent]);

  // Two weeks ahead of the last time Huddle was looked at, and it can stay open for days without drawing.
  useEffect(() => {
    if (!ready) return undefined;
    const onVisible = () => document.visibilityState === 'visible' && scheduleProgramReminders(latest.current());
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [ready]);

  // Tapped: their Log, where the workout is the first card.
  const open = useRef();
  open.current = (personId) => {
    const person = everyone.find((p) => String(p.id) === String(personId));
    if (person) selectPerson(person.id);
    navigate('/app/log');
  };
  useEffect(() => listenForReminderTaps((personId) => open.current(personId)), []);

  return reminded.map((p) => <TheirProgram key={p.id} personId={p.id} report={report} />);
}

function TheirProgram({ personId, report }) {
  const { active, loading, unavailable } = usePrograms(personId);
  const known = !loading && !unavailable;
  useEffect(() => {
    if (known) report(personId, active);
  }, [known, active, personId, report]);
  return null;
}
