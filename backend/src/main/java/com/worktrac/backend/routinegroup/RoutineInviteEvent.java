package com.worktrac.backend.routinegroup;

/**
 * An invitation to follow a family routine on your own phone (phase 6): one per person picked at
 * Start who has their own login, at most once per run (the member row's unique key). Goes as a push
 * to the login's phones when it has any and push is configured, else as an email.
 *
 * <p>Plain types only: the outbox stores it through an ObjectMapper with no java.time module.
 */
public record RoutineInviteEvent(
        Long userId,
        String email,
        Long personId,
        String personName,
        String starterName,
        String routineName,
        String groupKey) {
}
