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
import { possessive } from '../../utils/routineUpdate';
import { StartProgramSheet } from './ProgramSheets';

// Why somebody in this very program can't be picked, and what to do instead: a copy of theirs never changes by itself, so
// the changed program is given by stopping the one they have (2.7's end user test, PRG-F6, PRG-F7). Doing a finished copy
// again on their own page is the old version again, so that isn't offered here (Nate, 2027-01-02).
function whyNotNow({ name }, { finished, copy, own }) {
  const page = `${possessive(name)} page`;
  if (finished && copy) return `Finished. To start ${name} again with today’s version, stop it on ${page} first.`;
  if (finished) return own ? 'Finished' : `Finished. Do it again on ${page}.`;
  return copy ? `Doing this now. If you’ve changed it, stop it on ${page} first, then start it again.` : 'Doing this now';
}

// Where somebody else stopped partway, which this start would pick up (Nate, 2027-01-02): the program itself, or the copy
// of theirs the server takes up again, the oldest one made from it as it is now (ProgramGiving#startApart). Finished is
// not partway: that begins again.
function stoppedPartway(programs, program) {
  const theirs = (programs ?? []).find((p) => p.id === program.id)
    ?? (programs ?? []).filter((p) => p.copyOfId === program.id && p.copyOfVersion >= program.version).sort((a, b) => a.id - b.id)[0];
  if (!theirs?.mine?.endedAt || theirs.mine.entries.length === 0) return null;
  const plan = planOf(theirs);
  if (plan.finished) return null;
  return plan.done > 0 ? `Carries on after ${plan.done} of ${plan.total}.` : `Carries on in week ${plan.current.number}.`;
}

// The start sheet, for whoever this login can start it for, with what each of them is doing now: their lists are
// the ones kept for offline. Where people can't see each other (a trainer's clients) everyone but whose it is gets a
// copy of their own, which the server makes (ProgramGiving.java).
export default function StartFor({ program, onStart, ...sheet }) {
  const { activePersonId } = useAppState();
  const { account, people: everyone } = useAuth();
  const { canWritePerson, selfPersonId } = useAccountAccess();
  const people = (everyone ?? []).filter((p) => canWritePerson(p.id));
  const apart = account?.membersSeeEveryone === false;
  const lists = useQueries({
    queries: people.map((p) => ({ queryKey: queryKeys.programs(p.id), queryFn: () => listPrograms(p.id) })),
  });
  const doing = {};
  const inThis = new Map();
  const carryOn = new Map();
  people.forEach((p, i) => {
    const active = activeProgram(lists[i].data);
    if (active && program.id != null && (active.id === program.id || active.copyOfId === program.id)) {
      inThis.set(p.id, whyNotNow(p, { finished: planOf(active).finished, copy: active.id !== program.id, own: p.id === activePersonId }));
    }
    else {
      if (active && !planOf(active).finished) doing[p.id] = active.name; // a finished one has nothing to stop
      const from = program.id != null && p.id !== activePersonId ? stoppedPartway(lists[i].data, program) : null;
      if (from) carryOn.set(p.id, from);
    }
  });
  const { login, reminders } = useProgramReminders();
  return (
    <StartProgramSheet
      program={program}
      people={people}
      activePersonId={activePersonId}
      selfPersonId={selfPersonId}
      each={apart ? accountVocab(account?.vocab).member : null}
      doing={doing}
      inThis={inThis}
      carryOn={carryOn}
      // Until their list is here, it can't be said that they would lose their place.
      reading={new Set(people.filter((p, i) => program.id != null && p.id !== activePersonId && lists[i].isLoading).map((p) => p.id))}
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
