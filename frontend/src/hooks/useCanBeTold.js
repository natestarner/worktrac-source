import { useQuery } from '@tanstack/react-query';
import { listRoster } from '../api/roster';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from '../context/AuthContext';
import { planIncludes } from '../utils/planFeatures';
import { useAccountAccess } from './useAccountAccess';

// Pro: whether any of these people can be told that a routine or a program was put on their list, so whether "Let them
// know" is offered. Who has their own login comes from the roster (as does who turned these off), which a trainer's
// device already holds (offlineCacheWarm). Without it the switch isn't offered, and nobody is told anything the trainer
// didn't see.
export function useCanBeTold(personIds) {
  const { people, account } = useAuth();
  const { selfPersonId, isMember } = useAccountAccess();
  const canRemind = !isMember && planIncludes(account?.plan, 'CLIENT_REMINDERS'); // a client may not see the roster
  const { data: roster } = useQuery({
    queryKey: queryKeys.roster(undefined),
    queryFn: () => listRoster(),
    enabled: canRemind,
  });
  const me = String(selfPersonId ?? people?.find((p) => p.isPrimary)?.id);
  return canRemind && personIds.some((id) => String(id) !== me
    && roster?.some((entry) => entry.personId === id && entry.hasLogin && !entry.remindersOff) === true);
}
