package com.worktrac.backend.admin;

import java.time.Instant;

public record AdminPersonDto(
        Long id,
        String name,
        boolean isPrimary,
        Long accountId,
        String accountName,
        String userEmail,
        Instant createdAt,
        long routineCount,
        long sessionCount,
        long setCount,
        long checkInCount,
        Instant lastWorkoutAt,
        /**
         * The email of the login that signs in AS this person, or null for a profile with no login of
         * its own (most children). Not {@code userEmail}, which is the household owner's.
         */
        String ownLoginEmail) {
}
