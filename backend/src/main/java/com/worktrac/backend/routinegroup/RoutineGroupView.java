package com.worktrac.backend.routinegroup;

import java.time.Instant;
import java.util.List;

/**
 * A group as every phone in it reads it. {@code state} is the starter's run, as the starter's phone
 * sent it (JSON text). {@code serverNow} is the moment this answer was made, which each phone uses to
 * line its clock up with the server's, and so with the starter's.
 */
public record RoutineGroupView(
        String groupKey,
        Long routineId,
        String routineName,
        String starterName,
        long version,
        String status,
        String state,
        Instant serverNow,
        Instant startedAt,
        Instant starterSeenAt,
        Instant endedAt,
        List<Member> members) {

    /**
     * Someone the group knows about. {@code followState} is null for someone invited who hasn't opened
     * it. {@code finishedAt} is set beside 'left' for someone who ran it to the end on their own (V151).
     */
    public record Member(Long personId, String followState, Integer seg, Instant lastSeenAt, Instant joinedAt,
                         Instant leftAt, Instant finishedAt, Instant invitedAt, String inviteChannel) {
    }
}
