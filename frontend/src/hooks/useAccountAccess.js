import { useAuth } from '../context/AuthContext';

// The client's single answer to "what may this login do here?", read from /me's `membership`.
//
// ⚠️ CHROME ONLY. The server has already decided: every list is filtered by PersonService.list and
// every write is refused by requireWritablePerson before anything here is consulted. What this
// buys is a client that does not offer a control it knows will be refused. It is the same
// relationship AccountDto.plan has with SubscriptionService.isPlus, and it carries the same
// warning -- never treat it as the authority, and never derive a permission from it that the
// server did not state.
//
// ── WHY UNKNOWN FAILS OPEN ────────────────────────────────────────────────────────────────────
// `membership` is null in two situations, and the right answer for both is "assume full access":
//
//   1. A v1 auth snapshot, adopted at offline boot (see lib/authSnapshot.js). Every v1 snapshot
//      predates member logins entirely, so its holder IS their household's owner. Failing closed
//      would tell an owner, offline, that they may not edit their own household -- and they would
//      have no way to prove otherwise until they got a connection.
//   2. A signed-out or still-booting render, where nothing is drawn from it anyway.
//
// This mirrors AppSettingsTab's deliberate `plan !== 'FREE'` fail-open, for the same reason: a
// paying household must not be told its own feature is gone because a snapshot predates the field.
// The cost of being wrong is bounded and small -- a member briefly sees a control that then
// returns 403 -- because the server, not this hook, is what actually refuses.
export function useAccountAccess() {
  const { membership, people, account } = useAuth();

  const isMember = membership?.accountRole === 'MEMBER';
  // A household's "trusted member" (Pro calls it an assistant). Sees everyone and writes everyone
  // EXCEPT the account owner's own person, and owns nothing about the ACCOUNT -- no billing, no
  // deletion, no household settings, no account-wide export, no removing people, no deciding who
  // else is trusted. See AccountRole.MANAGER.
  const isManager = membership?.accountRole === 'MANAGER';
  // The owner's PERSON id, sent to non-owners only (MembershipDto.ownerPersonId). A manager's one
  // write refusal is this person, so canWritePerson needs it. Absent (an older snapshot, an owner)
  // means "nothing closed to me" -- fail open, like everything else here.
  const ownerPersonId = membership?.ownerPersonId ?? null;
  // ⚠️ Fails OPEN, exactly like the rest of this hook: an absent status (a v1 snapshot, a
  // still-booting render) means NOT paused. The alternative locks somebody out of the whole app
  // over a missing field they cannot do anything about -- and the server refuses every request
  // anyway, so being wrong here costs one 403 rather than a wrongly-bricked app.
  const isPaused = membership?.status === 'PAUSED_PLAN';
  const selfPersonId = membership?.personId ?? null;
  // Null for an owner by design -- the server resolves it only for non-owners (members and trusted
  // members), since an owner does not need telling who the owner is. Every consumer must render that absence as naming nobody rather
  // than printing "null".
  const ownerName = membership?.ownerName ?? null;

  // A trainer's account where clients don't see each other (AccountDto.membersSeeEveryone). Only an explicit
  // false: an older snapshot without the field reads as a family.
  const isPrivate = account?.membersSeeEveryone === false;

  return {
    isMember,
    isManager,
    /** A client who sees only their own training: their tag list is the tags on their own things. */
    isPrivateClient: isPrivate && isMember,
    /** The trainer, or an assistant, of clients who don't see each other. */
    hasPrivateClients: isPrivate && !isMember,
    /**
     * This login owns the ACCOUNT — billing, deletion, household settings.
     *
     * ⚠️ Written as "neither a member nor a manager" rather than `accountRole === 'OWNER'`, and the
     * difference is the whole fail-open contract at the top of this file. An unknown role (a v1
     * snapshot, a still-booting render) must answer TRUE, because every v1 snapshot's holder IS
     * their household's owner; `=== 'OWNER'` would answer false and tell an offline owner they may
     * not manage their own household, with no way to prove otherwise until they reconnect.
     *
     * ⚠️ It was `!isMember` until MANAGER existed, which silently made every assistant an owner in
     * the client's eyes — offering them billing and account deletion that the server refuses. Any
     * role added later is owner-shaped by default for the same fail-open reason, so a new
     * non-owning role MUST be subtracted here in the commit that adds it.
     */
    isOwner: !isMember && !isManager,
    /**
     * This login is suspended because the household is no longer on Plus.
     *
     * ⚠️ Unlike everything else on this hook, this is NOT chrome. It decides which screen renders
     * at all — see `PausedLoginScreen`. /me is the single authority for it and keeps answering 200
     * while paused, precisely so the client never has to infer this from a failed request: it
     * cannot tell a refusal from a briefly-unhappy backend by status alone, and guessing wrong is
     * the signed-out failure in docs/incidents/2026-07-27-db-outage-forced-logout.md.
     *
     * Offline, this comes from the auth snapshot's last-known value, which is the only truth
     * available and the correct degradation: it neither strands somebody who is fine nor pretends
     * a lapsed household is entitled.
     */
    isPaused,
    /** The person this login IS, if any. Identity, never authority — go through canWritePerson. */
    selfPersonId,
    /**
     * The household owner's name, or null. Answers "who do I ask?" for a member, and is what makes
     * the app's refusals actionable ("ask Nate to rename it"). Identity, never authority.
     */
    ownerName,
    /**
     * True when this login may change that person's training data.
     *
     * <p>A null/undefined personId answers true: it means "no specific person", which is the shape
     * a control has before a person is selected, and blocking there would disable the app during
     * the one frame between mount and auto-select.
     */
    canWritePerson(personId) {
      if (personId == null) return true;
      if (isManager) {
        // Everyone but the owner's own person -- PersonService.requireWritablePerson's
        // WRITE_ACCOUNT_OWNER rule. Unknown owner person (null) fails open.
        return ownerPersonId == null || String(ownerPersonId) !== String(personId);
      }
      if (!isMember) return true;
      return selfPersonId != null && String(selfPersonId) === String(personId);
    },
    /**
     * The sentence for a control canWritePerson refuses: a member is told they can only change
     * their own; a trusted member, looking at the owner, is told whose it is instead -- "only your
     * own" would be false for someone who can log for everyone else.
     */
    readOnlyMessage(personId) {
      if (isManager && ownerPersonId != null && String(ownerPersonId) === String(personId)) {
        return `Only ${ownerName || 'the account owner'} can change their own workouts.`;
      }
      return 'You can only change your own workouts.';
    },
    /**
     * The people this login can see — already filtered by the server.
     *
     * <p>Re-exported here so a screen reaching for "who can I see" lands on the same list as
     * everything else rather than being tempted to filter `people` itself.
     */
    visiblePeople: people,
  };
}
