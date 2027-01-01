import { useQueries } from '@tanstack/react-query';
import { listPrograms } from '../../api/programs';
import { queryKeys } from '../../api/queryKeys';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useProgramReminders } from '../../hooks/useProgramReminders';
import { setReminder } from '../../lib/programReminders';
import { accountVocab } from '../../utils/accountVocab';
import { activeProgram, planOf } from '../../utils/programPlan';
import { StartProgramSheet } from './ProgramSheets';

// The start sheet, for whoever this login can start it for, with what each of them is doing now: their lists are
// the ones kept for offline. Where people can't see each other (a trainer's clients) everyone but whose it is gets a
// copy of their own, which the server makes (ProgramGiving.java).
export default function StartFor({ program, onStart, ...sheet }) {
  const { activePersonId } = useAppState();
  const { account, people: everyone } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const people = (everyone ?? []).filter((p) => canWritePerson(p.id));
  const apart = account?.membersSeeEveryone === false;
  const lists = useQueries({
    queries: people.map((p) => ({ queryKey: queryKeys.programs(p.id), queryFn: () => listPrograms(p.id) })),
  });
  const doing = {};
  const inThis = new Set();
  people.forEach((p, i) => {
    const active = activeProgram(lists[i].data);
    if (active && program.id != null && (active.id === program.id || active.copyOfId === program.id)) inThis.add(p.id);
    else if (active && !planOf(active).finished) doing[p.id] = active.name; // a finished one has nothing to stop
  });
  const { login, reminders } = useProgramReminders();
  return (
    <StartProgramSheet
      program={program}
      people={people}
      activePersonId={activePersonId}
      each={apart ? accountVocab(account?.vocab).member : null}
      doing={doing}
      inThis={inThis}
      reminder={reminders[activePersonId] ?? null}
      onStart={({ reminder, ...request }) => {
        // This device's own, so it never waits for the start, and does nothing until there is a program.
        if (reminder !== undefined) setReminder(login, request.personIds, reminder);
        return onStart(request);
      }}
      {...sheet}
    />
  );
}
