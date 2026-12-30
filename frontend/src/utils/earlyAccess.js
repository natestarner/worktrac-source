// Early access (V137): an unreleased feature switched on for one household from the admin portal.
// The server lists every feature this household has, released ones included, on /me's
// `account.earlyAccess` (AccountDto), so the answer rides in the auth snapshot and holds offline.
//
// ⚠️ This decides only what the app OFFERS. The server refuses the feature itself for a household
// without it (409), so a stale snapshot can at worst show a control whose save is refused with the
// server's own message, never write anything it shouldn't.

export const EARLY_ACCESS = {
  FAMILY_ROUTINES: 'family_routines',
  TIMED_ROUTINES: 'timed_routines',
  PROGRAMS: 'programs',
};

const LABELS = {
  [EARLY_ACCESS.FAMILY_ROUTINES]: 'Family routines',
  [EARLY_ACCESS.TIMED_ROUTINES]: 'Timed routines',
  [EARLY_ACCESS.PROGRAMS]: 'Programs',
};

// An account from before the field existed (a snapshot written by an older build) has none: absent
// is "not switched on", the safe reading for a feature nobody has been given yet.
export function hasEarlyAccess(account, feature) {
  return Array.isArray(account?.earlyAccess) && account.earlyAccess.includes(feature);
}

// The admin portal's name for a feature key; an unknown key (a newer server) shows as itself.
export function earlyAccessLabel(feature) {
  return LABELS[feature] ?? feature;
}
