import { EARLY_ACCESS, hasEarlyAccess } from './earlyAccess';

// Whether a routine can be put on everyone's list here: the builder's Family switch, and "Share with family" on a
// routine just added. Two people or more who can see each other (a Pro practice on Private can't).
export function canShareWithFamily(account, people) {
  return (
    hasEarlyAccess(account, EARLY_ACCESS.FAMILY_ROUTINES) && (people?.length ?? 0) >= 2 && account?.membersSeeEveryone !== false
  );
}
