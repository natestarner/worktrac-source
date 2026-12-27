import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';

// Whether this household is asked "Who's doing this?" at the start of a family routine (useRoutineStart,
// and the same start on the Apple Watch).
export const asksWhoIsDoingIt = (account) =>
  hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES) && account?.membersSeeEveryone !== false;
