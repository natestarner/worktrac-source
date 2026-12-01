package com.worktrac.backend.admin;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * One login's membership in one household, for the Logins tab. A login in two households is two rows.
 *
 * <p>Curated like every admin DTO: {@code hasPassword} says whether a password exists, never anything
 * derived from it, and the Apple/Google subjects stay server-side -- only the provider and when it
 * was last used are here.
 */
public record AdminLoginDto(
        Long userId,
        String email,
        /** USER or ADMIN -- the platform flag, not the household role. */
        String platformRole,
        Instant createdAt,
        /** Non-null only while a lockout is still in force. */
        Instant lockedUntil,
        Long accountId,
        String accountName,
        /** OWNER, MANAGER (shown as "Trusted") or MEMBER. */
        String accountRole,
        /** The person this login signs in as, or null. */
        String personName,
        Instant joinedAt,
        /** PASSWORD, APPLE, GOOGLE -- every way this login can sign in. */
        List<String> signInMethods,
        /** When Apple or Google was last used to sign in, for whichever has been (null otherwise). */
        Instant appleLastUsedAt,
        Instant googleLastUsedAt,
        LocalDate lastSeenOn,
        long activeDaysLast30,
        List<String> platformsLast30,
        /** X-Huddle-Client on the login's most recent day, e.g. "ios/1.5.0+46". */
        String latestClientBuild,
        /** Custom exercises this login added, across its households, by creator stamp. */
        long customExercisesCreated) {
}
