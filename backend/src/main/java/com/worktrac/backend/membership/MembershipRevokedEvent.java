package com.worktrac.backend.membership;

/**
 * A login was removed, or an invitation withdrawn.
 *
 * <p>⚠️ <b>This is a security control, not a courtesy.</b> Without it somebody is simply, silently
 * signed out — and per {@code offline-internals.md} their queued offline writes can then never
 * land. They deserve to know that before they wonder where their sets went.
 *
 * <p>Sent to the person losing access, never to the owner: the owner just did it.
 */
public record MembershipRevokedEvent(
        String memberEmail,
        String accountName,
        String ownerName,
        boolean wasOnlyAnInvitation,
        // No household has the login any more, so it was deleted (Duet loop 3, P3). Absent on a
        // row queued by an older build, which Jackson reads as false: the old wording.
        boolean loginDeleted,
        // "household" or "practice" (AccountVocab), so the email says what the dialog said (round 1's
        // F6). Null on a row queued before it existed: the email says "household".
        String accountNoun,
        // The person was removed too, workouts and all (PersonRemovalService), so the email must not say
        // the workouts stay. Absent on an older row: false, which was always true then.
        boolean personRemoved) {
}
