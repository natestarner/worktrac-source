package com.worktrac.backend.workoutsession;

import java.time.Instant;

// lastActivityAt is when its latest set was logged, for the question before somebody else's workout is ended.
public record WorkoutSessionDto(Long id, Instant startedAt, Instant endedAt, boolean manual, Instant lastActivityAt) {

    public static WorkoutSessionDto from(WorkoutSession session) {
        return new WorkoutSessionDto(session.getId(), session.getStartedAt(), session.getEndedAt(), session.isManual(),
                session.getLastActivityAt());
    }
}
