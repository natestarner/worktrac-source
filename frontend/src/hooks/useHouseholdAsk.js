import { useAuth } from '../context/AuthContext';
import { declineHouseholdAsk, isHouseholdAskDeclined } from '../lib/householdAsk';
import { useAccountAccess } from './useAccountAccess';

// Whether to offer "Who else trains with you?" at the end of a workout: only while the household is one person, only
// for whoever can add one (MANAGE_PEOPLE is owner-only, and PersonPillBar hides its button from a member for the same
// reason), and only until it has been answered. A second person answers it; so does closing a finished workout with the
// offer on screen, which `decline` remembers. Without that, someone who trains alone was asked after every workout.
export function useHouseholdAsk() {
  const { people, account } = useAuth();
  const { isMember } = useAccountAccess();
  return {
    due: !isMember && (people?.length ?? 0) === 1 && !isHouseholdAskDeclined(account?.id),
    decline: () => declineHouseholdAsk(account?.id),
  };
}
