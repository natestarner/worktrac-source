package com.worktrac.backend.program;

import java.time.Instant;

/**
 * Something somebody did in a program. A durable write from the outbox, so no bean validation: a 4xx would
 * throw away what they did ({@link ProgramService#record}).
 */
public record ProgramEntryRequest(String key, String kind, Integer lap, Integer week, Long workoutId,
                                  String routineName, Instant happenedAt) {
}
