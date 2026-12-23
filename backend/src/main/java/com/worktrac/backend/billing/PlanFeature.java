package com.worktrac.backend.billing;

// What a PLAN includes. The tier-level mirror of membership/Permission, and it answers a different
// question from one: Permission asks "may this LOGIN do it", PlanFeature asks "does this HOUSEHOLD
// pay for it". Both must be true for anything gated by both.
//
// ⚠️ CALL SITES ASK FOR A FEATURE, NEVER FOR A TIER. There is exactly one place in the codebase
// that compares against a BillingPlan value -- BillingPlan.features() -- and adding a second is the
// bug, for exactly the reason a second `role == OWNER` comparison is (see AccountRole's header).
// `isPlus` used to be that comparison in boolean form, asked at eleven call sites; with a third
// tier on the roadmap each of those was a place the answer could drift.
//
// ⚠️ Note DATA_IMPORT sits beside membership/Permission.IMPORT_DATA and they are NOT the same
// thing. The permission says an owner may import and a member may not; the feature says the
// household's plan includes importing at all. ImportController checks both, and deliberately
// spells them differently so a reader cannot mistake one for the other.
public enum PlanFeature {

    /** History, PRs and Trends cover everything, rather than SubscriptionService.FREE_HISTORY_WINDOW. */
    FULL_HISTORY,

    /** Bringing past workouts in from a spreadsheet or another app. Export is free on every plan. */
    DATA_IMPORT,

    /** A personal login for anyone in the household. Without it a MEMBER is PAUSED_PLAN. */
    MEMBER_LOGINS,

    /**
     * The account may decide whether its members see each other, rather than always seeing
     * everyone.
     *
     * <p>This is what makes {@code accounts.members_see_everyone} settable. Without it the column
     * is forced ON — which is right for a family, where everyone expects to see everyone, and wrong
     * for a trainer whose clients must not see each other's numbers.
     *
     * <p>⚠️ It gates the SETTING, not the reading. Every account still HAS the column and every
     * guard still honours it; a plan without this feature simply cannot change it away from the
     * family default. That is deliberate: dropping the tier must not silently expose one client's
     * training to another, so the value is left exactly as it was (see AccountService).
     */
    PRIVATE_MEMBERS,

    /**
     * The account may hand out a MANAGER login — full reach over everyone, no say over the account.
     *
     * <p>Separate from MEMBER_LOGINS because the two need not travel together, even though today
     * every tier that has one has the other. A family calls this login a "trusted member" (a second
     * parent logging for the kids); a practice calls it an "assistant". Granted on Plus and Pro.
     *
     * <p>Gates PROMOTING only ({@code MembershipInviteService.setRole}). A plan that loses it does
     * not demote anyone: the logins pause with the plan instead (MembershipStatus), and the role
     * waits — the same posture as PRIVATE_MEMBERS's setting.
     */
    MANAGER_ROLE,

    /**
     * The trainer roster — everyone on the account, ordered by who has gone quietest.
     *
     * <p>⚠️ CHROME ONLY, and the one feature in this enum the SERVER never refuses on. Every number
     * on the roster is derived from workouts the caller can already read one person at a time, so
     * refusing the aggregate would protect nothing — it would decline a convenience while leaving
     * the information reachable. {@code GET /api/account/roster} is therefore gated on
     * {@code VIEW_OTHER_PEOPLE} alone.
     *
     * <p>What this grants is the ENTRY POINT. A roster of four people who live in the same house,
     * sorted by who trained least recently, is not a useful screen; a roster of forty clients is
     * the whole product. That is a discovery decision, not an access one.
     */
    ROSTER,

    /**
     * Check-ins -- a dated entry (weight, a note) about a person, recorded by themselves or by
     * whoever trains them.
     *
     * <p>⚠️ CHROME ONLY, the same shape as {@link #ROSTER}: {@code CheckInController} carries no
     * plan check at all, and a family recording their own bodyweight is harmless. What this gates
     * is the account-menu ENTRY POINT -- a family already has a person switcher and a profile for
     * that; a coaching relationship is what makes "Check-ins" a feature worth a menu item of its
     * own rather than noise beside Profile.
     */
    CHECK_INS,

    /**
     * A trainer telling a client something between sessions: the reminder on the roster, and "let them
     * know" when a routine is copied to them.
     *
     * <p>Unlike {@link #ROSTER} the server DOES refuse on this one, because it sends a message to
     * somebody else. A family doesn't need Huddle to nudge the person across the kitchen.
     */
    CLIENT_REMINDERS,

    /**
     * Connecting an AI app (Claude, ChatGPT) to read the household's training over MCP.
     *
     * <p>Checked in two places, the same pattern as FULL_HISTORY: on the consent page before a
     * connection is made, and on every tool call. A lapsed plan PAUSES a connection rather than
     * ending it -- the tools answer that the plan doesn't include AI connections, and resubscribing
     * resumes it with no reconnect. See docs/architecture/ai-connector.md.
     */
    AI_CONNECTIONS,

    /**
     * Sharing somebody OTHER than yourself with an AI app (the people you can log for: the owner for
     * anyone, a trusted login for anyone but the owner). Without it, a connection can include only the
     * login's own person.
     *
     * <p>⚠️ Plus has it and Pro deliberately does NOT, even though Pro is otherwise built FROM Plus:
     * on Pro the other people are a trainer's CLIENTS, and v1 keeps client data out of the
     * trainer's AI app until clients can consent for themselves. See BillingPlan.proFeatures().
     */
    AI_HOUSEHOLD_SHARING
}
